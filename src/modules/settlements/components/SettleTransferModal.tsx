import { AlertTriangle, Check, Copy, QrCode, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogFocusTrap } from "../../../app/hooks/useDialogFocusTrap";
import { useLedger } from "../../../app/providers/LedgerProvider";
import { updateFriend } from "../../../database/repositories/friendRepo";
import { recordSettlement } from "../../../database/repositories/settlementRepo";
import type { SettlementMethod } from "../../../database/types";
import {
  CURRENCY_SYMBOLS,
  formatCurrencyAmount,
} from "../../../shared/currency/format";
import {
  formatMinorToMajor,
  parseMajorToMinor,
} from "../../../shared/currency/money";
import { copyTextToClipboard } from "../../../shared/ui/clipboard";
import { generateUpiQrDataUrl } from "../qr";
import type { SettlementTransferItem } from "../transferQueue";
import { buildUpiPayUri, isValidUpiVpa } from "../upi";

interface SettleTransferModalProps {
  transfer: SettlementTransferItem;
  groupName?: string | undefined;
  onClose: () => void;
}

const ALL_METHODS: ReadonlyArray<{ id: SettlementMethod; label: string }> = [
  { id: "upi", label: "UPI" },
  { id: "cash", label: "Cash" },
  { id: "bank", label: "Bank" },
  { id: "other", label: "Other" },
];

export function SettleTransferModal({
  transfer,
  groupName,
  onClose,
}: SettleTransferModalProps) {
  const { profile, allFriends, refreshLedger, saveProfilePatch } = useLedger();

  const meId = profile?.id ?? "me";
  const myDisplayName = profile?.displayName ?? "You";

  const friendsById = useMemo(
    () => new Map(allFriends.map((f) => [f.id, f])),
    [allFriends],
  );

  const isMeDebtor = transfer.fromMemberId === meId;
  const isMeCreditor = transfer.toMemberId === meId;
  const isInr = transfer.currency === "INR";

  const resolveName = (memberId: string): string => {
    if (memberId === meId) {
      return myDisplayName || "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  const fromName = resolveName(transfer.fromMemberId);
  const toName = resolveName(transfer.toMemberId);

  const payeeFriend =
    transfer.toMemberId === meId
      ? undefined
      : friendsById.get(transfer.toMemberId);
  const payeeVpa =
    transfer.toMemberId === meId ? profile?.upiVpa : payeeFriend?.upiVpa;
  const hasValidPayeeUpi =
    payeeVpa !== undefined && isValidUpiVpa(payeeVpa);

  const defaultMajor = formatMinorToMajor(
    transfer.amountMinor,
    transfer.currency,
  );
  const [amountInput, setAmountInput] = useState(defaultMajor);
  const [method, setMethod] = useState<SettlementMethod>(() =>
    isInr && isMeDebtor ? "upi" : "cash",
  );
  const [upiRefInput, setUpiRefInput] = useState("");
  const [inlineUpiInput, setInlineUpiInput] = useState("");
  const [inlineUpiError, setInlineUpiError] = useState<string | null>(null);
  const [isSavingUpi, setIsSavingUpi] = useState(false);

  const [qrResult, setQrResult] = useState<{
    uri: string;
    dataUrl: string;
  } | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"vpa" | "amount" | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [hasSavedSettlement, setHasSavedSettlement] = useState(false);
  const [isRetryingRefresh, setIsRetryingRefresh] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useDialogFocusTrap(dialogRef, amountInputRef);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isBusy = isSubmitting || isSavingUpi || isRetryingRefresh;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusy, onClose]);

  const parsedAmount = useMemo((): {
    minor: number | null;
    error: string | null;
  } => {
    const trimmed = amountInput.trim();
    if (!trimmed) {
      return { minor: null, error: "Enter an amount greater than zero." };
    }
    try {
      const minor = parseMajorToMinor(trimmed, transfer.currency);
      if (minor <= 0) {
        return { minor: null, error: "Amount must be greater than zero." };
      }
      return { minor, error: null };
    } catch (err) {
      return {
        minor: null,
        error:
          err instanceof Error
            ? err.message
            : "Enter a valid amount for this currency.",
      };
    }
  }, [amountInput, transfer.currency]);

  const availableMethods = useMemo(
    () =>
      isInr ? ALL_METHODS : ALL_METHODS.filter((item) => item.id !== "upi"),
    [isInr],
  );

  const upiUri = useMemo(() => {
    if (
      method !== "upi" ||
      !isInr ||
      !hasValidPayeeUpi ||
      !payeeVpa ||
      parsedAmount.minor === null
    ) {
      return null;
    }
    try {
      return buildUpiPayUri({
        payeeVpa,
        payeeName: toName,
        amountMinor: parsedAmount.minor,
        currency: "INR",
        note: groupName ? `Settle ${groupName}` : "Settle Untangle",
      });
    } catch {
      return null;
    }
  }, [
    method,
    isInr,
    hasValidPayeeUpi,
    payeeVpa,
    parsedAmount.minor,
    toName,
    groupName,
  ]);

  useEffect(() => {
    if (!upiUri) {
      setQrResult(null);
      setQrError(null);
      return;
    }

    let cancelled = false;
    setQrError(null);

    void generateUpiQrDataUrl(upiUri)
      .then((dataUrl) => {
        if (!cancelled) {
          setQrResult({ uri: upiUri, dataUrl });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrResult(null);
          setQrError("Could not generate QR code.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  async function handleCopy(text: string, key: "vpa" | "amount"): Promise<void> {
    const copied = await copyTextToClipboard(text);
    if (!copied) {
      return;
    }
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
    }, 2000);
  }

  async function handleSaveInlineUpi(): Promise<void> {
    const trimmed = inlineUpiInput.trim();
    if (!isValidUpiVpa(trimmed)) {
      setInlineUpiError("Enter a valid UPI ID (e.g. name@bank).");
      return;
    }

    setInlineUpiError(null);
    setIsSavingUpi(true);
    try {
      if (transfer.toMemberId === meId) {
        await saveProfilePatch({ upiVpa: trimmed });
      } else {
        await updateFriend(transfer.toMemberId, { upiVpa: trimmed });
        await refreshLedger();
      }
      setInlineUpiInput("");
    } catch (err) {
      setInlineUpiError(
        err instanceof Error ? err.message : "Could not save UPI ID.",
      );
    } finally {
      setIsSavingUpi(false);
    }
  }

  async function handleSubmit(): Promise<void> {
    if (parsedAmount.minor === null || isBusy || hasSavedSettlement) {
      return;
    }

    setSubmitError(null);
    setRefreshError(null);
    setIsSubmitting(true);
    const trimmedRef = upiRefInput.trim();

    try {
      await recordSettlement({
        ...(transfer.groupId !== undefined
          ? { groupId: transfer.groupId }
          : {}),
        fromMemberId: transfer.fromMemberId,
        toMemberId: transfer.toMemberId,
        amountMinor: parsedAmount.minor,
        currency: transfer.currency,
        method,
        status: "confirmed",
        ...(method === "upi" && trimmedRef ? { upiRef: trimmedRef } : {}),
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Could not record settlement.",
      );
      setIsSubmitting(false);
      return;
    }

    setHasSavedSettlement(true);

    try {
      await refreshLedger();
      setIsSubmitting(false);
      onClose();
    } catch {
      setIsSubmitting(false);
      setRefreshError(
        "Settlement saved locally, but failed to refresh balances. Retry refresh to update the screen.",
      );
    }
  }

  async function handleRetryRefresh(): Promise<void> {
    if (isRetryingRefresh) {
      return;
    }
    setIsRetryingRefresh(true);
    setRefreshError(null);
    try {
      await refreshLedger();
      setIsRetryingRefresh(false);
      onClose();
    } catch {
      setIsRetryingRefresh(false);
      setRefreshError(
        "Settlement saved locally, but failed to refresh balances. Retry refresh to update the screen.",
      );
    }
  }

  const modalTitle = isMeDebtor
    ? `Settle with ${toName}`
    : isMeCreditor
      ? `Record Received from ${fromName}`
      : "Record Settlement";

  const currencySymbol =
    CURRENCY_SYMBOLS[transfer.currency]?.trim() || transfer.currency;
  const formattedSuggested = formatCurrencyAmount(
    transfer.amountMinor,
    transfer.currency,
  );
  const formattedEdited =
    parsedAmount.minor !== null
      ? formatCurrencyAmount(parsedAmount.minor, transfer.currency)
      : formattedSuggested;

  const isAmountEdited = amountInput.trim() !== defaultMajor;
  const editedMajorText =
    parsedAmount.minor !== null
      ? formatMinorToMajor(parsedAmount.minor, transfer.currency)
      : defaultMajor;

  const submitLabel = isMeCreditor
    ? `Record ${formattedEdited} Received`
    : `Mark ${formattedEdited} Paid`;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal-card settle-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settle-modal-title"
      >
        <div className="modal-sticky-header">
          <div className="settle-modal-title-wrap">
            <h2 id="settle-modal-title" className="modal-title">
              {modalTitle}
            </h2>
            <div className="settle-modal-badges">
              <span className="neutral-pill">{`${fromName} → ${toName}`}</span>
              {groupName && <span className="neutral-pill">{groupName}</span>}
            </div>
          </div>

          <button
            type="button"
            className="modal-close-btn"
            aria-label="Close modal"
            onClick={onClose}
            disabled={isBusy}
          >
            <X size={20} strokeWidth={1.5} />
          </button>
        </div>

        <div className="modal-scroll-body settle-modal-body">
          {/* Section 1: Amount Input */}
          <section className="settle-section" aria-label="Settlement amount">
            <label htmlFor="settle-amount-input" className="form-label">
              Amount *
            </label>
            <div className="amount-input-wrap">
              <span className="amount-prefix">{currencySymbol}</span>
              <input
                ref={amountInputRef}
                id="settle-amount-input"
                type="text"
                inputMode="decimal"
                className="form-input amount-input tabular-currency"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                disabled={isBusy}
              />
            </div>

            <div className="settle-amount-helper">
              <span className="tabular-currency">
                {`Suggested full balance: ${formattedSuggested}`}
              </span>
              {isAmountEdited && (
                <button
                  type="button"
                  className="settle-reset-link"
                  onClick={() => setAmountInput(defaultMajor)}
                  disabled={isBusy}
                >
                  Use full amount
                </button>
              )}
            </div>

            {parsedAmount.error && (
              <p className="form-error" role="alert">
                {parsedAmount.error}
              </p>
            )}

            {parsedAmount.minor !== null &&
              parsedAmount.minor > transfer.amountMinor && (
                <div className="upi-confirm-strip" role="status">
                  <div className="upi-confirm-warning">
                    <AlertTriangle
                      size={16}
                      strokeWidth={1.75}
                      className="upi-confirm-icon"
                      aria-hidden="true"
                    />
                    <span>
                      {`Exceeds current balance by ${formatCurrencyAmount(
                        parsedAmount.minor - transfer.amountMinor,
                        transfer.currency,
                      )} — recording this will reverse the remaining balance.`}
                    </span>
                  </div>
                </div>
              )}
          </section>

          {/* Section 2: Payment Method Tabs */}
          <section className="settle-section" aria-label="Payment method">
            <span className="form-label">Payment Method</span>
            <div
              className="segmented-tabs settle-method-tabs"
              role="tablist"
              aria-label="Payment method"
            >
              {availableMethods.map((item) => {
                const isActive = method === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={
                      isActive ? "segmented-tab is-active" : "segmented-tab"
                    }
                    onClick={() => setMethod(item.id)}
                    disabled={isBusy}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 3: UPI Redirect, Live QR & Copy Fallback Panel */}
          {method === "upi" && isInr && (
            <section className="settle-section" aria-label="UPI payment details">
              {hasValidPayeeUpi && payeeVpa ? (
                <div className="settle-upi-panel">
                  {!isMeDebtor && (
                    <p className="settle-qr-caption">
                      {isMeCreditor
                        ? `Show this QR to ${fromName} to scan and pay you`
                        : `Scan to pay ${toName}`}
                    </p>
                  )}

                  <div className="settle-qr-frame">
                    {upiUri && qrResult && qrResult.uri === upiUri ? (
                      <img
                        src={qrResult.dataUrl}
                        alt={`UPI QR code for ${toName}`}
                        width={200}
                        height={200}
                        className="settle-qr-image"
                      />
                    ) : (
                      <div className="settle-qr-placeholder">
                        <QrCode size={32} strokeWidth={1.5} aria-hidden="true" />
                        <span>
                          {qrError ?? "Enter a valid amount to preview QR"}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="settle-vpa-summary">
                    <span className="settle-vpa-text">{payeeVpa}</span>
                    <span className="neutral-pill">UPI Added</span>
                  </div>

                  <div className="settle-copy-row">
                    <button
                      type="button"
                      className="btn-secondary settle-copy-btn"
                      onClick={() => void handleCopy(payeeVpa, "vpa")}
                    >
                      {copiedKey === "vpa" ? (
                        <Check size={14} strokeWidth={1.75} />
                      ) : (
                        <Copy size={14} strokeWidth={1.5} />
                      )}
                      <span>
                        {copiedKey === "vpa" ? "Copied" : "Copy UPI ID"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary settle-copy-btn"
                      onClick={() => void handleCopy(editedMajorText, "amount")}
                    >
                      {copiedKey === "amount" ? (
                        <Check size={14} strokeWidth={1.75} />
                      ) : (
                        <Copy size={14} strokeWidth={1.5} />
                      )}
                      <span>
                        {copiedKey === "amount" ? "Copied" : "Copy Amount"}
                      </span>
                    </button>
                  </div>

                  {isMeDebtor && (
                    <>
                      {upiUri ? (
                        <a
                          href={upiUri}
                          className="btn-coral-outline settle-open-upi-btn"
                        >
                          {`Open UPI App (${formattedEdited})`}
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="btn-coral-outline settle-open-upi-btn"
                          disabled
                        >
                          {`Open UPI App (${formattedEdited})`}
                        </button>
                      )}

                      <div className="upi-confirm-strip" role="note">
                        <div className="upi-confirm-warning">
                          <AlertTriangle
                            size={16}
                            strokeWidth={1.75}
                            className="upi-confirm-icon"
                            aria-hidden="true"
                          />
                          <span>
                            Untangle only redirects to your UPI app and cannot
                            verify payments. Mark paid only after your transfer
                            succeeds.
                          </span>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="form-field">
                    <label htmlFor="settle-rrn-input" className="form-label">
                      UPI RRN / Reference ID (optional)
                    </label>
                    <input
                      id="settle-rrn-input"
                      type="text"
                      className="form-input tabular-currency"
                      placeholder="UPI RRN / Reference ID (optional)"
                      value={upiRefInput}
                      onChange={(e) => setUpiRefInput(e.target.value)}
                      disabled={isBusy}
                      maxLength={35}
                    />
                  </div>
                </div>
              ) : (
                <div className="settle-missing-upi-card">
                  <p className="settle-missing-upi-title">
                    {`No UPI ID saved for ${toName}.`}
                  </p>
                  <div className="settle-inline-upi-row">
                    <input
                      type="text"
                      className="form-input"
                      placeholder="name@bank"
                      aria-label={`UPI ID for ${toName}`}
                      value={inlineUpiInput}
                      onChange={(e) => {
                        setInlineUpiInput(e.target.value);
                        if (inlineUpiError) {
                          setInlineUpiError(null);
                        }
                      }}
                      disabled={isBusy}
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void handleSaveInlineUpi()}
                      disabled={isBusy}
                    >
                      {isSavingUpi ? "Saving..." : "Save UPI ID"}
                    </button>
                  </div>
                  {inlineUpiError && (
                    <p className="form-error" role="alert">
                      {inlineUpiError}
                    </p>
                  )}
                  <p className="settle-missing-upi-hint">
                    Or switch to Cash / Bank above to record manually.
                  </p>
                </div>
              )}
            </section>
          )}

          {submitError && (
            <p className="form-error" role="alert">
              {submitError}
            </p>
          )}

          {refreshError && (
            <div className="upi-confirm-strip" role="alert">
              <div className="upi-confirm-warning">
                <AlertTriangle
                  size={16}
                  strokeWidth={1.75}
                  className="upi-confirm-icon"
                  aria-hidden="true"
                />
                <span>{refreshError}</span>
              </div>
              <div className="upi-confirm-buttons">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void handleRetryRefresh()}
                  disabled={isRetryingRefresh}
                >
                  {isRetryingRefresh ? "Refreshing..." : "Retry Refresh"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={onClose}
                  disabled={isRetryingRefresh}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-sticky-footer">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={isBusy}
          >
            {hasSavedSettlement ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            className="btn-primary tabular-currency"
            onClick={() => void handleSubmit()}
            disabled={parsedAmount.minor === null || isBusy || hasSavedSettlement}
          >
            {isSubmitting
              ? "Recording..."
              : hasSavedSettlement
                ? "Recorded"
                : submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

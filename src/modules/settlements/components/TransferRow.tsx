import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import type { Friend } from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";
import { getAvatarPalette, getInitials } from "../../../shared/ui/avatar";
import type { SettlementTransferItem } from "../transferQueue";
import { buildUpiPayUri, isValidUpiVpa } from "../upi";

export interface TransferRowProps {
  transfer: SettlementTransferItem;
  meId: string;
  myDisplayName: string;
  friendsById: ReadonlyMap<string, Friend>;
  groupName?: string | undefined;
  pendingUpiTransfer: SettlementTransferItem | null;
  isRecording: boolean;
  recordError: string | null;
  onStartUpiRedirect: (transfer: SettlementTransferItem) => void;
  onDismissUpi: (transferId: string) => void;
  onConfirmUpiPaid: (
    transfer: SettlementTransferItem,
    upiRef: string,
  ) => Promise<void>;
  onOpenSettleModal: (transfer: SettlementTransferItem) => void;
}

export function TransferRow({
  transfer,
  meId,
  myDisplayName,
  friendsById,
  groupName,
  pendingUpiTransfer,
  isRecording,
  recordError,
  onStartUpiRedirect,
  onDismissUpi,
  onConfirmUpiPaid,
  onOpenSettleModal,
}: TransferRowProps) {
  const [upiRefInput, setUpiRefInput] = useState("");

  const isMeDebtor = transfer.fromMemberId === meId;
  const isMeCreditor = transfer.toMemberId === meId;

  const resolveName = (memberId: string): string => {
    if (memberId === meId) {
      return myDisplayName || "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  const fromName = resolveName(transfer.fromMemberId);
  const toName = resolveName(transfer.toMemberId);

  const counterpartId = isMeDebtor
    ? transfer.toMemberId
    : isMeCreditor
      ? transfer.fromMemberId
      : transfer.toMemberId;
  const counterpart = friendsById.get(counterpartId);
  const payee = friendsById.get(transfer.toMemberId);

  const avatarName = counterpart?.name ?? toName;
  const palette = getAvatarPalette(counterpartId);

  const headline = isMeDebtor
    ? `You owe ${toName}`
    : isMeCreditor
      ? `${fromName} owes You`
      : `${fromName} owes ${toName}`;

  const displayVpa = isMeCreditor ? counterpart?.upiVpa : payee?.upiVpa;
  const hasValidPayeeUpi =
    payee?.upiVpa !== undefined && isValidUpiVpa(payee.upiVpa);
  const canPayViaUpi =
    isMeDebtor && transfer.currency === "INR" && hasValidPayeeUpi;

  const formattedPlainAmount = formatCurrencyAmount(
    transfer.amountMinor,
    transfer.currency,
  );
  const formattedSignedAmount = isMeDebtor
    ? formatCurrencyAmount(-transfer.amountMinor, transfer.currency, {
        signed: true,
      })
    : isMeCreditor
      ? formatCurrencyAmount(transfer.amountMinor, transfer.currency, {
          signed: true,
        })
      : formattedPlainAmount;

  let upiUri: string | null = null;
  if (canPayViaUpi && payee?.upiVpa) {
    try {
      upiUri = buildUpiPayUri({
        payeeVpa: payee.upiVpa,
        payeeName: payee.name,
        amountMinor: transfer.amountMinor,
        currency: "INR",
        note: groupName ? `Settle ${groupName}` : "Settle Untangle",
      });
    } catch {
      upiUri = null;
    }
  }

  const confirmTransfer = pendingUpiTransfer ?? transfer;
  const formattedConfirmAmount = formatCurrencyAmount(
    confirmTransfer.amountMinor,
    confirmTransfer.currency,
  );

  const handleConfirmSubmit = async () => {
    await onConfirmUpiPaid(confirmTransfer, upiRefInput);
  };

  const handleDismiss = () => {
    setUpiRefInput("");
    onDismissUpi(transfer.id);
  };

  return (
    <article className="transfer-row" aria-label={headline}>
      <div className="transfer-row-main">
        <div className="transfer-row-left">
          <div
            className="friend-avatar transfer-avatar"
            style={{ backgroundColor: palette.bg, color: palette.fg }}
            aria-hidden="true"
          >
            {getInitials(avatarName, "FR")}
          </div>

          <div className="transfer-meta">
            <div className="transfer-headline-row">
              <span className="transfer-headline">{headline}</span>
              <span
                className={
                  isMeDebtor
                    ? "transfer-amount is-debit tabular-currency"
                    : isMeCreditor
                      ? "transfer-amount is-credit tabular-currency"
                      : "transfer-amount tabular-currency"
                }
              >
                {formattedSignedAmount}
              </span>
            </div>

            <div className="transfer-subrow">
              {displayVpa ? (
                <>
                  <span className="transfer-vpa">{displayVpa}</span>
                  <span className="neutral-pill">UPI Added</span>
                </>
              ) : (
                <span className="transfer-vpa">No UPI ID</span>
              )}
            </div>
          </div>
        </div>

        <div className="transfer-actions">
          {canPayViaUpi && upiUri ? (
            <>
              <a
                href={upiUri}
                className="btn-primary transfer-btn-upi"
                onClick={() => onStartUpiRedirect(transfer)}
              >
                {`Pay ${formattedPlainAmount} via UPI`}
              </a>
              <button
                type="button"
                className="btn-secondary transfer-btn-secondary"
                onClick={() => onOpenSettleModal(transfer)}
              >
                Settle / QR
              </button>
            </>
          ) : isMeDebtor ? (
            <button
              type="button"
              className="btn-coral-outline transfer-btn-secondary"
              onClick={() => onOpenSettleModal(transfer)}
            >
              Settle Up
            </button>
          ) : isMeCreditor ? (
            <button
              type="button"
              className="btn-secondary transfer-btn-secondary"
              onClick={() => onOpenSettleModal(transfer)}
            >
              Record Received
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary transfer-btn-secondary"
              onClick={() => onOpenSettleModal(transfer)}
            >
              Record Settlement
            </button>
          )}
        </div>
      </div>

      {pendingUpiTransfer !== null && (
        <div
          className="upi-confirm-strip"
          role="region"
          aria-label="Confirm UPI payment"
        >
          <div className="upi-confirm-warning">
            <AlertTriangle
              size={16}
              strokeWidth={1.75}
              className="upi-confirm-icon"
              aria-hidden="true"
            />
            <span>
              Redirected to UPI app. Confirm only after your transfer succeeds.
            </span>
          </div>

          <div className="upi-confirm-controls">
            <input
              type="text"
              className="form-input upi-rrn-input tabular-currency"
              placeholder="UPI RRN / Reference ID (optional)"
              aria-label="UPI RRN / Reference ID (optional)"
              value={upiRefInput}
              onChange={(e) => setUpiRefInput(e.target.value)}
              disabled={isRecording}
              maxLength={35}
            />
            <div className="upi-confirm-buttons">
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleConfirmSubmit()}
                disabled={isRecording}
              >
                {isRecording
                  ? "Recording..."
                  : `Mark ${formattedConfirmAmount} Paid`}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleDismiss}
                disabled={isRecording}
              >
                Dismiss
              </button>
            </div>
          </div>

          {recordError && (
            <p className="upi-confirm-error" role="alert">
              {recordError}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

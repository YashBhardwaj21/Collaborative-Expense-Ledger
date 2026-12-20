import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { LocalProfile } from "../../database/types";
import { CURRENCY_EXPONENT } from "../../shared/currency/money";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import { BrandMark } from "./BrandMark";

const CURRENCY_LABELS: Readonly<Record<string, string>> = {
  INR: "INR — Indian Rupee (₹)",
  USD: "USD — US Dollar ($)",
  EUR: "EUR — Euro (€)",
  GBP: "GBP — British Pound (£)",
  CAD: "CAD — Canadian Dollar (C$)",
  JPY: "JPY — Japanese Yen (¥)",
  KRW: "KRW — South Korean Won (₩)",
  CLP: "CLP — Chilean Peso (CLP)",
  KWD: "KWD — Kuwaiti Dinar (KD)",
  BHD: "BHD — Bahraini Dinar (BD)",
  OMR: "OMR — Omani Rial (OMR)",
  TND: "TND — Tunisian Dinar (DT)",
};

export interface ProfileFormValues {
  displayName: string;
  defaultCurrency: string;
  upiVpa: string | undefined;
}

interface ProfileModalProps {
  mode: "create" | "edit";
  initialProfile?: LocalProfile | null;
  onSubmit: (values: ProfileFormValues) => Promise<void>;
  onClose?: () => void;
}

export function ProfileModal({
  mode,
  initialProfile,
  onSubmit,
  onClose,
}: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(
    initialProfile?.displayName ?? "",
  );
  const [defaultCurrency, setDefaultCurrency] = useState(
    initialProfile?.defaultCurrency ?? "INR",
  );
  const [upiVpa, setUpiVpa] = useState(initialProfile?.upiVpa ?? "");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useDialogFocusTrap(dialogRef, nameInputRef);

  useEffect(() => {
    if (mode !== "edit" || !onClose || isSubmitting) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode, onClose, isSubmitting]);

  const currencyCodes = Object.keys(CURRENCY_EXPONENT);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedName = displayName.trim();
    if (trimmedName.length === 0) {
      setErrorMessage("Please enter a display name.");
      nameInputRef.current?.focus();
      return;
    }

    const trimmedUpi = upiVpa.trim();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await onSubmit({
        displayName: trimmedName,
        defaultCurrency,
        upiVpa: trimmedUpi.length > 0 ? trimmedUpi : undefined,
      });
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to save profile.",
      );
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={(e) => {
        if (mode === "edit" && onClose && !isSubmitting && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div ref={dialogRef} className={`modal-card profile-modal-card is-${mode}`}>
        <div className="modal-header">
          {mode === "create" && (
            <div className="modal-badge"><BrandMark size={24} /></div>
          )}
          <h2 id="profile-modal-title" className="modal-title">
            {mode === "create" ? "Set up your local profile" : "Edit profile"}
          </h2>
          {mode === "create" ? (
            <p className="modal-subtitle">Your ledger stays in this browser.</p>
          ) : (
            <button type="button" className="icon-action-btn" aria-label="Close modal"
              onClick={onClose} disabled={isSubmitting}>
              <X size={18} />
            </button>
          )}
        </div>

        <form className="modal-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="form-field">
            <label htmlFor="profile-display-name" className="form-label">
              Display Name <span className="required-mark">*</span>
            </label>
            <input
              ref={nameInputRef}
              id="profile-display-name"
              type="text"
              className="form-input"
              placeholder="Your name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="profile-currency" className="form-label">
              Default Currency
            </label>
            <select
              id="profile-currency"
              className="form-select"
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value)}
              disabled={isSubmitting}
            >
              {currencyCodes.map((code) => (
                <option key={code} value={code}>
                  {CURRENCY_LABELS[code] ?? code}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="profile-upi" className="form-label">
              Optional UPI ID
            </label>
            <input
              id="profile-upi"
              type="text"
              className="form-input"
              placeholder="name@bank"
              value={upiVpa}
              onChange={(e) => setUpiVpa(e.target.value)}
              disabled={isSubmitting}
            />
            <p className="form-helper">
              Stored locally only — not bank-verified
            </p>
          </div>

          {errorMessage && (
            <p className="form-error" role="alert">
              {errorMessage}
            </p>
          )}

          <div className="modal-actions">
            {mode === "edit" && onClose && (
              <button
                type="button"
                className="btn-secondary modal-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="btn-primary modal-submit-btn"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? "Saving..."
                : mode === "create"
                  ? "Start Using Untangle"
                  : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

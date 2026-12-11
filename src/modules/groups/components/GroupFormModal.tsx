import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useDialogFocusTrap } from "../../../app/hooks/useDialogFocusTrap";
import type {
  CreateGroupInput,
  UpdateGroupPatch,
} from "../../../database/repositories/groupRepo";
import type {
  Friend,
  Group,
  GroupType,
  LocalProfile,
} from "../../../database/types";
import { CURRENCY_EXPONENT } from "../../../shared/currency/money";
import { GROUP_TYPE_LABELS } from "./GroupCard";

const GROUP_TYPES: readonly GroupType[] = ["trip", "flat", "dining", "custom"];

interface GroupFormModalProps {
  mode: "create" | "edit";
  editingGroup?: Group | null | undefined;
  profile: LocalProfile | null;
  activeFriends: readonly Friend[];
  onCreate: (input: CreateGroupInput) => Promise<void>;
  onUpdate: (id: string, patch: UpdateGroupPatch) => Promise<void>;
  onSwitchToFriends?: (() => void) | undefined;
  onClose: () => void;
}

export function GroupFormModal({
  mode,
  editingGroup,
  profile,
  activeFriends,
  onCreate,
  onUpdate,
  onSwitchToFriends,
  onClose,
}: GroupFormModalProps) {
  const [name, setName] = useState(
    mode === "edit" && editingGroup ? editingGroup.name : "",
  );
  const [type, setType] = useState<GroupType>(
    mode === "edit" && editingGroup ? editingGroup.type : "trip",
  );
  const [currency, setCurrency] = useState(
    mode === "edit" && editingGroup
      ? editingGroup.currency
      : (profile?.defaultCurrency ?? "INR"),
  );
  const [simplifyDebts, setSimplifyDebts] = useState(
    mode === "edit" && editingGroup ? editingGroup.simplifyDebts : true,
  );
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(() =>
    mode === "edit" && editingGroup ? editingGroup.memberIds : ["me"],
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useDialogFocusTrap(dialogRef, nameInputRef);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isSubmitting]);

  function toggleMember(memberId: string): void {
    setSelectedMemberIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setErrorMessage("Group name is required.");
      nameInputRef.current?.focus();
      return;
    }

    if (mode === "create" && selectedMemberIds.length === 0) {
      setErrorMessage("Select at least one member for the group.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      if (mode === "create") {
        await onCreate({
          name: trimmedName,
          type,
          currency,
          simplifyDebts,
          memberIds: selectedMemberIds,
        });
      } else if (editingGroup) {
        await onUpdate(editingGroup.id, {
          name: trimmedName,
          type,
          currency,
          simplifyDebts,
        });
      }
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to save group.",
      );
      setIsSubmitting(false);
    }
  }

  const currencyCodes = Object.keys(CURRENCY_EXPONENT);
  const myLabel = `You (${profile?.displayName ?? "Me"})`;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-modal-title"
      onClick={(e) => {
        if (!isSubmitting && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div ref={dialogRef} className="modal-card group-modal-card">
        <div className="friend-sheet-header">
          <h2 id="group-modal-title" className="friend-sheet-title">
            {mode === "edit" ? "Edit Group" : "New Group"}
          </h2>
          <button
            type="button"
            className="icon-action-btn"
            onClick={() => {
              if (!isSubmitting) {
                onClose();
              }
            }}
            disabled={isSubmitting}
            aria-label="Close modal"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <form className="modal-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="form-field">
            <label htmlFor="group-name-input" className="form-label">
              Group Name <span className="required-mark">*</span>
            </label>
            <input
              ref={nameInputRef}
              id="group-name-input"
              type="text"
              className="form-input"
              placeholder="e.g. Goa Trip"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="form-field">
            <span className="form-label">Group Type</span>
            <div className="chip-group" role="radiogroup" aria-label="Group Type">
              {GROUP_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={type === t}
                  className={type === t ? "type-chip is-active" : "type-chip"}
                  onClick={() => setType(t)}
                  disabled={isSubmitting}
                >
                  {GROUP_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="group-currency-select" className="form-label">
              Base Currency
            </label>
            <select
              id="group-currency-select"
              className="form-select"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              disabled={isSubmitting}
            >
              {currencyCodes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          <div className="group-switch-row">
            <div>
              <span id="group-simplify-label" className="form-label">
                Simplify Debts
              </span>
              <p className="form-helper">
                Minimize total repayments inside each currency.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={simplifyDebts}
              aria-labelledby="group-simplify-label"
              className={
                simplifyDebts ? "toggle-switch is-on" : "toggle-switch"
              }
              onClick={() => setSimplifyDebts((prev) => !prev)}
              disabled={isSubmitting}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          {mode === "create" && (
            <div className="form-field">
              <div className="members-label-row">
                <span className="form-label">
                  Members <span className="required-mark">*</span>
                </span>
                {activeFriends.length === 0 && onSwitchToFriends && (
                  <button
                    type="button"
                    className="text-link-btn"
                    disabled={isSubmitting}
                    onClick={() => {
                      if (!isSubmitting) {
                        onClose();
                        onSwitchToFriends();
                      }
                    }}
                  >
                    <Plus size={13} strokeWidth={2} />
                    <span>Create friend first</span>
                  </button>
                )}
              </div>

              <div className="member-checkbox-list">
                <label className="member-checkbox-item">
                  <input
                    type="checkbox"
                    checked={selectedMemberIds.includes("me")}
                    onChange={() => toggleMember("me")}
                    disabled={isSubmitting}
                  />
                  <span>{myLabel}</span>
                </label>

                {activeFriends.map((friend) => (
                  <label key={friend.id} className="member-checkbox-item">
                    <input
                      type="checkbox"
                      checked={selectedMemberIds.includes(friend.id)}
                      onChange={() => toggleMember(friend.id)}
                      disabled={isSubmitting}
                    />
                    <span>{friend.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {errorMessage && (
            <p className="form-error" role="alert">
              {errorMessage}
            </p>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary modal-cancel-btn"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary modal-submit-btn"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? "Saving..."
                : mode === "edit"
                  ? "Save Changes"
                  : "Create Group"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UpdateFriendPatch } from "../../../database/repositories/friendRepo";
import type { Friend } from "../../../database/types";

export interface FriendDraft {
  name: string;
  upiVpa: string;
}

export interface FriendFormProps {
  mode: "create" | "edit";
  editingFriend?: Friend | null | undefined;
  draft?: FriendDraft | undefined;
  onDraftChange?: ((draft: FriendDraft) => void) | undefined;
  isSubmitting?: boolean | undefined;
  onCreate: (input: { name: string; upiVpa?: string }) => Promise<void>;
  onUpdate: (id: string, patch: UpdateFriendPatch) => Promise<void>;
  onCancel?: (() => void) | undefined;
  autoFocus?: boolean;
}

export function FriendForm({
  mode,
  editingFriend,
  draft,
  onDraftChange,
  isSubmitting: externalSubmitting,
  onCreate,
  onUpdate,
  onCancel,
  autoFocus = false,
}: FriendFormProps) {
  const [localName, setLocalName] = useState(
    mode === "edit" && editingFriend ? editingFriend.name : "",
  );
  const [localUpi, setLocalUpi] = useState(
    mode === "edit" && editingFriend ? (editingFriend.upiVpa ?? "") : "",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [localSubmitting, setLocalSubmitting] = useState(false);

  const isControlled = draft !== undefined && onDraftChange !== undefined;
  const name = isControlled ? draft.name : localName;
  const upiVpa = isControlled ? draft.upiVpa : localUpi;
  const isSubmitting = externalSubmitting ?? localSubmitting;

  const nameInputRef = useRef<HTMLInputElement>(null);
  const formSessionRef = useRef(0);

  useEffect(() => {
    formSessionRef.current += 1;
    if (!isControlled) {
      if (mode === "edit" && editingFriend) {
        setLocalName(editingFriend.name);
        setLocalUpi(editingFriend.upiVpa ?? "");
      } else {
        setLocalName("");
        setLocalUpi("");
      }
    }
    setErrorMessage(null);
  }, [mode, editingFriend?.id, isControlled]);

  useEffect(() => {
    if (autoFocus) {
      nameInputRef.current?.focus();
    }
  }, [autoFocus, mode, editingFriend]);

  function updateName(next: string): void {
    if (isControlled) {
      onDraftChange({ name: next, upiVpa });
    } else {
      setLocalName(next);
    }
  }

  function updateUpi(next: string): void {
    if (isControlled) {
      onDraftChange({ name, upiVpa: next });
    } else {
      setLocalUpi(next);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setErrorMessage("Display name is required.");
      nameInputRef.current?.focus();
      return;
    }

    const trimmedUpi = upiVpa.trim();
    const sessionAtStart = formSessionRef.current;
    setErrorMessage(null);
    setLocalSubmitting(true);

    try {
      if (mode === "create" || !editingFriend) {
        await onCreate({
          name: trimmedName,
          ...(trimmedUpi.length > 0 ? { upiVpa: trimmedUpi } : {}),
        });
        if (!isControlled && formSessionRef.current === sessionAtStart) {
          setLocalName("");
          setLocalUpi("");
        }
      } else {
        const patch: UpdateFriendPatch = {
          name: trimmedName,
        };
        if (trimmedUpi.length > 0) {
          if (trimmedUpi !== editingFriend.upiVpa) {
            patch.upiVpa = trimmedUpi;
          }
        } else if (editingFriend.upiVpa !== undefined) {
          // Explicitly clear previously stored UPI ID
          patch.upiVpa = undefined;
        }
        await onUpdate(editingFriend.id, patch);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to save friend.",
      );
    } finally {
      setLocalSubmitting(false);
    }
  }

  return (
    <form className="friend-form" onSubmit={(e) => void handleSubmit(e)}>
      <div className="form-field">
        <label htmlFor={`friend-name-${mode}`} className="form-label">
          Display Name <span className="required-mark">*</span>
        </label>
        <input
          ref={nameInputRef}
          id={`friend-name-${mode}`}
          type="text"
          className="form-input"
          placeholder="e.g. Priya Sharma"
          value={name}
          onChange={(e) => updateName(e.target.value)}
          disabled={isSubmitting}
          required
        />
      </div>

      <div className="form-field">
        <label htmlFor={`friend-upi-${mode}`} className="form-label">
          Optional UPI ID
        </label>
        <input
          id={`friend-upi-${mode}`}
          type="text"
          className="form-input"
          placeholder="name@bank"
          value={upiVpa}
          onChange={(e) => updateUpi(e.target.value)}
          disabled={isSubmitting}
        />
        <p className="form-helper">Stored locally only — not bank-verified</p>
      </div>

      {errorMessage && (
        <p className="form-error" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="friend-form-actions">
        {onCancel && (
          <button
            type="button"
            className="btn-secondary friend-cancel-btn"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary friend-submit-btn"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? "Saving..."
            : mode === "edit"
              ? "Save Changes"
              : "Add Friend"}
        </button>
      </div>
    </form>
  );
}

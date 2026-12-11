import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocusTrap } from "../../../app/hooks/useDialogFocusTrap";
import type { UpdateFriendPatch } from "../../../database/repositories/friendRepo";
import type { Friend } from "../../../database/types";
import { FriendForm, type FriendDraft } from "./FriendForm";

interface FriendFormModalProps {
  mode: "create" | "edit";
  editingFriend?: Friend | null | undefined;
  draft?: FriendDraft | undefined;
  onDraftChange?: ((draft: FriendDraft) => void) | undefined;
  isSubmitting?: boolean | undefined;
  onCreate: (input: { name: string; upiVpa?: string }) => Promise<void>;
  onUpdate: (id: string, patch: UpdateFriendPatch) => Promise<void>;
  onClose: () => void;
}

export function FriendFormModal({
  mode,
  editingFriend,
  draft,
  onDraftChange,
  isSubmitting,
  onCreate,
  onUpdate,
  onClose,
}: FriendFormModalProps) {
  const [localSaving, setLocalSaving] = useState(false);
  const isSaving = isSubmitting ?? localSaving;
  const dialogRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef(0);

  useDialogFocusTrap(dialogRef);

  useEffect(() => {
    sessionRef.current += 1;
  }, [mode, editingFriend?.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isSaving]);

  return (
    <div
      className="modal-backdrop friend-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="friend-modal-title"
      onClick={(e) => {
        if (!isSaving && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div ref={dialogRef} className="modal-card friend-sheet-card">
        <div className="friend-sheet-header">
          <h2 id="friend-modal-title" className="friend-sheet-title">
            {mode === "edit" ? "Edit Friend" : "Add Friend"}
          </h2>
          <button
            type="button"
            className="icon-action-btn"
            onClick={() => {
              if (!isSaving) {
                onClose();
              }
            }}
            disabled={isSaving}
            aria-label="Close modal"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <FriendForm
          mode={mode}
          editingFriend={editingFriend ?? null}
          draft={draft}
          onDraftChange={onDraftChange}
          isSubmitting={isSaving}
          onCreate={async (input) => {
            const sessionAtStart = sessionRef.current;
            setLocalSaving(true);
            try {
              await onCreate(input);
              if (sessionRef.current === sessionAtStart) {
                onClose();
              }
            } finally {
              setLocalSaving(false);
            }
          }}
          onUpdate={async (id, patch) => {
            const sessionAtStart = sessionRef.current;
            setLocalSaving(true);
            try {
              await onUpdate(id, patch);
              if (sessionRef.current === sessionAtStart) {
                onClose();
              }
            } finally {
              setLocalSaving(false);
            }
          }}
          onCancel={isSaving ? undefined : onClose}
          autoFocus
        />
      </div>
    </div>
  );
}

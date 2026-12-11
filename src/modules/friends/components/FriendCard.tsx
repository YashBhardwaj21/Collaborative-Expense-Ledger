import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import type { Friend } from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";

const AVATAR_PALETTES: ReadonlyArray<{ bg: string; fg: string }> = [
  { bg: "#F8DCE0", fg: "#9F2B3B" },
  { bg: "#DCF3EA", fg: "#0D7A48" },
  { bg: "#EAE6FA", fg: "#5B439E" },
  { bg: "#F9ECD4", fg: "#9A5B13" },
  { bg: "#E0EFFB", fg: "#1E5F9E" },
];

function getFriendInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "FR";
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase();
}

function getAvatarPalette(id: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTES[hash % AVATAR_PALETTES.length] ?? AVATAR_PALETTES[0]!;
}

export function formatSignedBalancePill(
  netMinor: number,
  currency: string,
): string {
  return formatCurrencyAmount(netMinor, currency, { signed: true });
}

interface FriendCardProps {
  friend: Friend;
  balancesByCurrency: Readonly<Record<string, number>> | undefined;
  isSelected: boolean;
  onEdit: (friend: Friend) => void;
  onToggleArchive: (friend: Friend) => void;
  onDelete: (friend: Friend) => void;
}

export function FriendCard({
  friend,
  balancesByCurrency,
  isSelected,
  onEdit,
  onToggleArchive,
  onDelete,
}: FriendCardProps) {
  const palette = getAvatarPalette(friend.id);
  const isArchived = friend.archivedAt !== undefined;
  const currencyEntries = balancesByCurrency
    ? Object.entries(balancesByCurrency).filter(([, net]) => net !== 0)
    : [];

  return (
    <article
      className={isSelected ? "friend-card is-selected" : "friend-card"}
      aria-label={friend.name}
    >
      <div className="friend-card-left">
        <div
          className="friend-avatar"
          style={{ backgroundColor: palette.bg, color: palette.fg }}
          aria-hidden="true"
        >
          {getFriendInitials(friend.name)}
        </div>

        <div className="friend-meta">
          <div className="friend-name-row">
            <span className="friend-name">{friend.name}</span>
          </div>
          <div className="friend-subtitle">
            {friend.upiVpa ?? "No UPI ID added"}
          </div>
          {(friend.upiVpa || isArchived) && (
            <div className="friend-badges">
              {friend.upiVpa && <span className="neutral-pill">UPI Added</span>}
              {isArchived && <span className="neutral-pill">Archived</span>}
            </div>
          )}
        </div>
      </div>

      <div className="friend-card-right">
        <div className="friend-balances">
          {currencyEntries.length > 0 ? (
            currencyEntries.map(([currency, netMinor]) => (
              <span
                key={currency}
                className={
                  netMinor > 0
                    ? "balance-pill is-credit tabular-currency"
                    : "balance-pill is-debit tabular-currency"
                }
              >
                {formatSignedBalancePill(netMinor, currency)}
              </span>
            ))
          ) : (
            <span className="balance-pill is-settled">Settled</span>
          )}
        </div>

        <div className="friend-actions">
          <button
            type="button"
            className="icon-action-btn"
            onClick={() => onEdit(friend)}
            aria-label={`Edit ${friend.name}`}
            title={`Edit ${friend.name}`}
          >
            <Pencil size={16} strokeWidth={1.5} />
          </button>

          <button
            type="button"
            className="icon-action-btn"
            onClick={() => onToggleArchive(friend)}
            aria-label={
              isArchived
                ? `Unarchive ${friend.name}`
                : `Archive ${friend.name}`
            }
            title={
              isArchived
                ? `Unarchive ${friend.name}`
                : `Archive ${friend.name}`
            }
          >
            {isArchived ? (
              <ArchiveRestore size={16} strokeWidth={1.5} />
            ) : (
              <Archive size={16} strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            className="icon-action-btn is-danger"
            onClick={() => onDelete(friend)}
            aria-label={`Delete ${friend.name}`}
            title={`Delete ${friend.name}`}
          >
            <Trash2 size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </article>
  );
}

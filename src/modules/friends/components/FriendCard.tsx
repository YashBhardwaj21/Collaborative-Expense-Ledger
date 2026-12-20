import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import type { Friend } from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";
import { getAvatarPalette, getInitials } from "../../../shared/ui/avatar";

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
          {getInitials(friend.name, "FR")}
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

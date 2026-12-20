import { CheckCircle2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLedger } from "../../app/providers/LedgerProvider";
import { recordSettlement } from "../../database/repositories/settlementRepo";
import { CURRENCY_SYMBOLS } from "../../shared/currency/format";
import { SettlementHistoryList } from "./components/SettlementHistoryList";
import { SettleTransferModal } from "./components/SettleTransferModal";
import { TransferRow } from "./components/TransferRow";
import {
  buildSettlementTransferQueue,
  type SettlementScope,
  type SettlementTransferItem,
} from "./transferQueue";

function formatCurrencySectionTitle(currency: string): string {
  const symbol = CURRENCY_SYMBOLS[currency]?.trim();
  if (symbol && symbol !== currency) {
    return `${currency} (${symbol}) Transfers`;
  }
  return `${currency} Transfers`;
}

export interface SettlementsPageProps {
  defaultGroupId?: string | undefined;
  onOpenSettleModal?: ((transfer: SettlementTransferItem) => void) | undefined;
}

export function SettlementsPage({
  defaultGroupId,
  onOpenSettleModal,
}: SettlementsPageProps) {
  const {
    profile,
    allFriends,
    groups,
    deletedGroups,
    expenses,
    settlements,
    refreshLedger,
  } = useLedger();

  const meId = profile?.id ?? "me";
  const myDisplayName = profile?.displayName ?? "You";

  const [selectedScope, setSelectedScope] = useState<string>(() => {
    if (defaultGroupId && groups.some((g) => g.id === defaultGroupId)) {
      return defaultGroupId;
    }
    return "all-friends";
  });

  useEffect(() => {
    if (defaultGroupId && groups.some((g) => g.id === defaultGroupId)) {
      setSelectedScope(defaultGroupId);
    } else if (defaultGroupId === undefined) {
      setSelectedScope("all-friends");
    }
    // Only resync when defaultGroupId prop changes; group deletion fallback is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultGroupId]);

  useEffect(() => {
    if (
      selectedScope !== "all-friends" &&
      !groups.some((g) => g.id === selectedScope)
    ) {
      setSelectedScope("all-friends");
    }
  }, [groups, selectedScope]);

  const [pendingUpiById, setPendingUpiById] = useState<
    Readonly<Record<string, SettlementTransferItem>>
  >({});
  const [awaitingRefreshIds, setAwaitingRefreshIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordErrors, setRecordErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [modalTransfer, setModalTransfer] =
    useState<SettlementTransferItem | null>(null);

  const friendsById = useMemo(
    () => new Map(allFriends.map((f) => [f.id, f])),
    [allFriends],
  );
  const groupsById = useMemo(
    () => new Map([...groups, ...deletedGroups].map((g) => [g.id, g])),
    [groups, deletedGroups],
  );

  const scope: SettlementScope = useMemo(
    () =>
      selectedScope === "all-friends"
        ? { type: "all-friends" }
        : { type: "group", groupId: selectedScope },
    [selectedScope],
  );

  const queue = useMemo(
    () =>
      buildSettlementTransferQueue({
        scope,
        meId,
        groups,
        expenses,
        settlements,
      }),
    [scope, meId, groups, expenses, settlements],
  );

  const currencyEntries = useMemo(
    () =>
      Object.entries(queue.transfersByCurrency)
        .map(
          ([currency, list]) =>
            [
              currency,
              list.filter((item) => !awaitingRefreshIds.has(item.id)),
            ] as const,
        )
        .filter(([, list]) => list.length > 0)
        .sort(([a], [b]) => a.localeCompare(b)),
    [queue.transfersByCurrency, awaitingRefreshIds],
  );

  const showSimplifiedBadge =
    scope.type === "group" &&
    queue.simplifyDebts === true &&
    queue.rawObligationCount !== undefined &&
    queue.transferCount !== undefined &&
    queue.rawObligationCount > queue.transferCount;

  function handleStartUpiRedirect(transfer: SettlementTransferItem): void {
    setPendingUpiById((prev) => ({
      ...prev,
      [transfer.id]: transfer,
    }));
    setRecordErrors((prev) => {
      if (!(transfer.id in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[transfer.id];
      return next;
    });
  }

  function handleDismissUpi(transferId: string): void {
    setPendingUpiById((prev) => {
      if (!(transferId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[transferId];
      return next;
    });
    setRecordErrors((prev) => {
      if (!(transferId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[transferId];
      return next;
    });
  }

  async function handleConfirmUpiPaid(
    transfer: SettlementTransferItem,
    rawUpiRef: string,
  ): Promise<void> {
    if (recordingId !== null) {
      return;
    }

    const trimmedRef = rawUpiRef.trim();
    setRecordingId(transfer.id);
    setRefreshError(null);
    setRecordErrors((prev) => {
      const next = { ...prev };
      delete next[transfer.id];
      return next;
    });

    try {
      await recordSettlement({
        ...(transfer.groupId !== undefined
          ? { groupId: transfer.groupId }
          : {}),
        fromMemberId: transfer.fromMemberId,
        toMemberId: transfer.toMemberId,
        amountMinor: transfer.amountMinor,
        currency: "INR",
        method: "upi",
        status: "confirmed",
        ...(trimmedRef ? { upiRef: trimmedRef } : {}),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not record settlement.";
      setRecordErrors((prev) => ({
        ...prev,
        [transfer.id]: message,
      }));
      setRecordingId(null);
      return;
    }

    setPendingUpiById((prev) => {
      if (!(transfer.id in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[transfer.id];
      return next;
    });
    setAwaitingRefreshIds((prev) => {
      const next = new Set(prev);
      next.add(transfer.id);
      return next;
    });

    try {
      await refreshLedger();
      setAwaitingRefreshIds((prev) => {
        if (!prev.has(transfer.id)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(transfer.id);
        return next;
      });
    } catch (err) {
      setRefreshError(
        err instanceof Error
          ? err.message
          : "Settlement saved, but could not refresh ledger.",
      );
    } finally {
      setRecordingId(null);
    }
  }

  function handleOpenModal(transfer: SettlementTransferItem): void {
    setModalTransfer(transfer);
    onOpenSettleModal?.(transfer);
  }

  return (
    <div className="settlements-page">
      <div className="settlements-toolbar">
        <div className="settlements-scope-control">
          <label htmlFor="settlements-scope-select" className="sr-only">
            Settlement scope
          </label>
          <select
            id="settlements-scope-select"
            className="form-input settlements-scope-select"
            value={selectedScope}
            onChange={(e) => setSelectedScope(e.target.value)}
            aria-label="Settlement scope"
          >
            <option value="all-friends">All Friends (Cross-Group)</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </div>

        {showSimplifiedBadge && (
          <span className="simplified-badge tabular-currency">
            {`Simplified: ${queue.rawObligationCount} IOUs → ${queue.transferCount} Transfers`}
          </span>
        )}
      </div>

      {scope.type === "all-friends" && (
        <p className="settlements-scope-note">
          Logs a general settlement with this friend. Group-internal balances
          stay separate until settled inside each group.
        </p>
      )}

      {refreshError && (
        <p className="upi-confirm-error" role="alert">
          {refreshError}
        </p>
      )}

      {currencyEntries.length === 0 ? (
        <section className="surface-card settlements-empty-card">
          <div className="settlements-empty-icon" aria-hidden="true">
            <CheckCircle2 size={24} strokeWidth={1.5} />
          </div>
          <h2 className="settlements-empty-title">All settled up</h2>
          <p className="settlements-empty-copy">
            No pending transfers for this view.
          </p>
        </section>
      ) : (
        <div className="settlements-sections">
          {currencyEntries.map(([currency, transfers]) => (
            <section
              key={currency}
              className="settlements-currency-section"
              aria-label={formatCurrencySectionTitle(currency)}
            >
              <h2 className="settlements-currency-heading">
                {formatCurrencySectionTitle(currency)}
              </h2>
              <div className="transfer-list-card">
                {transfers.map((transfer) => (
                  <TransferRow
                    key={transfer.id}
                    transfer={transfer}
                    meId={meId}
                    myDisplayName={myDisplayName}
                    friendsById={friendsById}
                    groupName={
                      transfer.groupId
                        ? groupsById.get(transfer.groupId)?.name
                        : undefined
                    }
                    pendingUpiTransfer={pendingUpiById[transfer.id] ?? null}
                    isRecording={recordingId === transfer.id}
                    recordError={recordErrors[transfer.id] ?? null}
                    onStartUpiRedirect={handleStartUpiRedirect}
                    onDismissUpi={handleDismissUpi}
                    onConfirmUpiPaid={handleConfirmUpiPaid}
                    onOpenSettleModal={handleOpenModal}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {modalTransfer && (
        <SettleTransferModal
          transfer={modalTransfer}
          groupName={
            modalTransfer.groupId
              ? groupsById.get(modalTransfer.groupId)?.name
              : undefined
          }
          onClose={() => setModalTransfer(null)}
        />
      )}

      <SettlementHistoryList
        scope={scope}
        settlements={settlements}
        meId={meId}
        friendsById={friendsById}
        groupsById={groupsById}
        onRefresh={refreshLedger}
      />
    </div>
  );
}

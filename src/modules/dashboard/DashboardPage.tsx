import {
  ArrowLeftRight,
  Check,
  Copy,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLedger } from "../../app/providers/LedgerProvider";
import { formatCurrencyAmount } from "../../shared/currency/format";
import { copyTextToClipboard } from "../../shared/ui/clipboard";
import { formatShortDate } from "../../shared/ui/date";
import {
  buildDashboardViewModel,
  buildGroupTextSummary,
  searchLedger,
} from "./index";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatEpochShortDate(epochMs: number): string {
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const monthLabel = MONTH_NAMES[date.getMonth()] ?? "";
  return `${monthLabel} ${date.getDate()}`;
}

export interface DashboardPageProps {
  onAddExpense: () => void;
  onOpenFriendsGroups: (groupId?: string) => void;
  onOpenExpenses: (expenseId?: string) => void;
  onOpenSettlements: (groupId?: string) => void;
}

export function DashboardPage({
  onAddExpense,
  onOpenFriendsGroups,
  onOpenExpenses,
  onOpenSettlements,
}: DashboardPageProps) {
  const { profile, allFriends, groups, expenses, settlements } = useLedger();

  const meId = profile?.id ?? "me";
  const meName = profile?.displayName ?? "You";
  const defaultCurrency = profile?.defaultCurrency ?? "INR";

  const [searchQuery, setSearchQuery] = useState("");
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const friendsById = useMemo(
    () => new Map(allFriends.map((f) => [f.id, f])),
    [allFriends],
  );
  const groupsById = useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups],
  );

  const vm = useMemo(
    () =>
      buildDashboardViewModel({
        meId,
        defaultCurrency,
        friends: allFriends,
        groups,
        expenses,
        settlements,
      }),
    [meId, defaultCurrency, allFriends, groups, expenses, settlements],
  );

  const trimmedQuery = searchQuery.trim();
  const searchResults = useMemo(
    () =>
      trimmedQuery.length > 0
        ? searchLedger(trimmedQuery, {
            meId,
            meName,
            friends: allFriends,
            groups,
            expenses,
            settlements,
          })
        : { expenses: [], settlements: [] },
    [trimmedQuery, meId, meName, allFriends, groups, expenses, settlements],
  );

  const isFreshVault =
    groups.length === 0 && expenses.length === 0 && settlements.length === 0;

  if (isFreshVault) {
    return (
      <section className="surface-card dashboard-empty-card">
        <div className="placeholder-icon-wrap" aria-hidden="true">
          <Users size={22} strokeWidth={1.5} />
        </div>
        <h2 className="dashboard-empty-title">Your local ledger is empty</h2>
        <p className="dashboard-empty-copy">
          Create a group for trips or flatmates, or log your first 1-to-1
          expense. Everything stays in your browser.
        </p>
        <div className="dashboard-empty-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onOpenFriendsGroups()}
          >
            <Plus size={15} strokeWidth={2} />
            <span>Create First Group</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={onAddExpense}
          >
            <Plus size={15} strokeWidth={2} />
            <span>Add First Expense</span>
          </button>
        </div>
      </section>
    );
  }

  const primaryKpi = vm.kpis[0] ?? {
    currency: defaultCurrency,
    owedToMeMinor: 0,
    iOweMinor: 0,
    netMinor: 0,
  };
  const secondaryKpis = vm.kpis.slice(1);

  const primaryOwedStr =
    primaryKpi.owedToMeMinor > 0
      ? formatCurrencyAmount(primaryKpi.owedToMeMinor, primaryKpi.currency, {
          signed: true,
        })
      : formatCurrencyAmount(0, primaryKpi.currency);

  const primaryIOweStr =
    primaryKpi.iOweMinor > 0
      ? formatCurrencyAmount(-primaryKpi.iOweMinor, primaryKpi.currency, {
          signed: true,
        })
      : formatCurrencyAmount(0, primaryKpi.currency);

  const primaryNetStr =
    primaryKpi.netMinor !== 0
      ? formatCurrencyAmount(primaryKpi.netMinor, primaryKpi.currency, {
          signed: true,
        })
      : formatCurrencyAmount(0, primaryKpi.currency);

  const netStatusLabel =
    primaryKpi.netMinor > 0
      ? `Positive · ${vm.activeGroupCards.length} active ${vm.activeGroupCards.length === 1 ? "group" : "groups"}`
      : primaryKpi.netMinor < 0
        ? `Negative · ${vm.activeGroupCards.length} active ${vm.activeGroupCards.length === 1 ? "group" : "groups"}`
        : "All settled up";

  async function handleCopyGroupSummary(groupId: string): Promise<void> {
    const group = groupsById.get(groupId);
    if (!group) {
      return;
    }
    const text = buildGroupTextSummary({
      group,
      meId,
      meName,
      meUpiVpa: profile?.upiVpa,
      friends: allFriends,
      expenses,
      settlements,
    });

    const copied = await copyTextToClipboard(text);
    if (!copied) {
      return;
    }
    setCopiedGroupId(groupId);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedGroupId(null);
    }, 2000);
  }

  const resolveMemberName = (memberId: string): string => {
    if (memberId === meId) {
      return "You";
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  };

  const recentItems = vm.recentActivity.slice(0, 8);
  const totalSearchMatches =
    searchResults.expenses.length + searchResults.settlements.length;

  return (
    <div className="dashboard-page">
      {/* Row 1 Desktop: 3-Column KPI Bento */}
      <section
        className="dashboard-kpi-desktop"
        aria-label="Balance summary"
      >
        <article className="surface-card dashboard-kpi-card">
          <span className="dashboard-kpi-label">You Are Owed</span>
          <div className="dashboard-kpi-value-row">
            <span
              className={
                primaryKpi.owedToMeMinor > 0
                  ? "dashboard-kpi-value is-credit tabular-currency"
                  : "dashboard-kpi-value is-muted tabular-currency"
              }
            >
              {primaryOwedStr}
            </span>
            {secondaryKpis
              .filter((b) => b.owedToMeMinor > 0)
              .map((b) => (
                <span
                  key={b.currency}
                  className="balance-pill is-credit tabular-currency"
                >
                  {formatCurrencyAmount(b.owedToMeMinor, b.currency, {
                    signed: true,
                  })}
                </span>
              ))}
          </div>
          <span className="dashboard-kpi-sub">
            {vm.groupsOwedToMeCount > 0
              ? `Across ${vm.groupsOwedToMeCount} active ${vm.groupsOwedToMeCount === 1 ? "group" : "groups"}`
              : "No pending receivables"}
          </span>
        </article>

        <article className="surface-card dashboard-kpi-card">
          <span className="dashboard-kpi-label">You Owe</span>
          <div className="dashboard-kpi-value-row">
            <span
              className={
                primaryKpi.iOweMinor > 0
                  ? "dashboard-kpi-value is-debit tabular-currency"
                  : "dashboard-kpi-value is-muted tabular-currency"
              }
            >
              {primaryIOweStr}
            </span>
            {secondaryKpis
              .filter((b) => b.iOweMinor > 0)
              .map((b) => (
                <span
                  key={b.currency}
                  className="balance-pill is-debit tabular-currency"
                >
                  {formatCurrencyAmount(-b.iOweMinor, b.currency, {
                    signed: true,
                  })}
                </span>
              ))}
          </div>
          <span className="dashboard-kpi-sub">
            {vm.groupsIOweCount > 0
              ? `Across ${vm.groupsIOweCount} active ${vm.groupsIOweCount === 1 ? "group" : "groups"}`
              : "You owe nothing"}
          </span>
        </article>

        <article className="surface-card dashboard-kpi-card">
          <span className="dashboard-kpi-label">Net Balance</span>
          <div className="dashboard-kpi-value-row">
            <span
              className={
                primaryKpi.netMinor > 0
                  ? "dashboard-kpi-value is-credit tabular-currency"
                  : primaryKpi.netMinor < 0
                    ? "dashboard-kpi-value is-debit tabular-currency"
                    : "dashboard-kpi-value tabular-currency"
              }
            >
              {primaryNetStr}
            </span>
            {secondaryKpis
              .filter((b) => b.netMinor !== 0)
              .map((b) => (
                <span
                  key={b.currency}
                  className={
                    b.netMinor > 0
                      ? "balance-pill is-credit tabular-currency"
                      : "balance-pill is-debit tabular-currency"
                  }
                >
                  {formatCurrencyAmount(b.netMinor, b.currency, {
                    signed: true,
                  })}
                </span>
              ))}
          </div>
          <span className="dashboard-kpi-sub">{netStatusLabel}</span>
        </article>
      </section>

      {/* Row 1 Mobile: Compact Net Balance Card */}
      <section
        className="surface-card dashboard-kpi-mobile"
        aria-label="Mobile balance summary"
      >
        <div className="dashboard-kpi-mobile-top">
          <span className="dashboard-kpi-label">Net Balance</span>
          <div className="dashboard-kpi-value-row">
            <span
              className={
                primaryKpi.netMinor > 0
                  ? "dashboard-kpi-value is-credit tabular-currency"
                  : primaryKpi.netMinor < 0
                    ? "dashboard-kpi-value is-debit tabular-currency"
                    : "dashboard-kpi-value tabular-currency"
              }
            >
              {primaryNetStr}
            </span>
            {secondaryKpis
              .filter((b) => b.netMinor !== 0)
              .map((b) => (
                <span
                  key={b.currency}
                  className={
                    b.netMinor > 0
                      ? "balance-pill is-credit tabular-currency"
                      : "balance-pill is-debit tabular-currency"
                  }
                >
                  {formatCurrencyAmount(b.netMinor, b.currency, {
                    signed: true,
                  })}
                </span>
              ))}
          </div>
        </div>

        <div className="dashboard-kpi-mobile-split">
          <div className="dashboard-kpi-mobile-cell">
            <span className="dashboard-kpi-mobile-label">Owed:</span>
            <span className="dashboard-kpi-mobile-amt is-credit tabular-currency">
              {primaryOwedStr}
            </span>
          </div>
          <div className="dashboard-kpi-mobile-cell">
            <span className="dashboard-kpi-mobile-label">You Owe:</span>
            <span className="dashboard-kpi-mobile-amt is-debit tabular-currency">
              {primaryIOweStr}
            </span>
          </div>
        </div>
      </section>

      {/* Row 2: Global Search Bar */}
      <div className="dashboard-search-bar">
        <Search
          size={17}
          strokeWidth={1.6}
          className="dashboard-search-icon"
          aria-hidden="true"
        />
        <input
          type="search"
          className="dashboard-search-input"
          placeholder="Search expenses, notes, categories, or friends..."
          aria-label="Search expenses, notes, categories, or friends"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery.length > 0 && (
          <button
            type="button"
            className="dashboard-search-clear"
            aria-label="Clear search"
            onClick={() => setSearchQuery("")}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Row 3: Search Results OR 2-Column Workspace Grid */}
      {trimmedQuery.length > 0 ? (
        <section
          className="surface-card dashboard-search-results"
          aria-label="Search results"
        >
          <div className="dashboard-card-header">
            <div>
              <h2 className="dashboard-card-title">Search Results</h2>
              <p className="dashboard-card-sub">
                {`${totalSearchMatches} ${totalSearchMatches === 1 ? "match" : "matches"} for "${trimmedQuery}"`}
              </p>
            </div>
          </div>

          {totalSearchMatches === 0 ? (
            <div className="dashboard-card-empty">
              No matching expenses or settlements.
            </div>
          ) : (
            <div className="dashboard-search-groups">
              {searchResults.expenses.length > 0 && (
                <div className="dashboard-search-section">
                  <h3 className="dashboard-search-subheading">
                    {`Expenses (${searchResults.expenses.length})`}
                  </h3>
                  <div className="dashboard-list">
                    {searchResults.expenses.map((exp) => {
                      const groupName = exp.groupId
                        ? groupsById.get(exp.groupId)?.name
                        : undefined;
                      return (
                        <button
                          key={exp.id}
                          type="button"
                          className="dashboard-activity-row"
                          onClick={() => onOpenExpenses(exp.id)}
                        >
                          <span className="dashboard-activity-date tabular-currency">
                            {formatShortDate(exp.date)}
                          </span>
                          <div className="dashboard-activity-meta">
                            <span className="dashboard-activity-title">
                              {exp.description}
                            </span>
                            <span className="dashboard-activity-sub">
                              {groupName ?? "1-to-1"}
                            </span>
                          </div>
                          <span className="dashboard-activity-amount tabular-currency">
                            {formatCurrencyAmount(exp.totalMinor, exp.currency)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {searchResults.settlements.length > 0 && (
                <div className="dashboard-search-section">
                  <h3 className="dashboard-search-subheading">
                    {`Settlements (${searchResults.settlements.length})`}
                  </h3>
                  <div className="dashboard-list">
                    {searchResults.settlements.map((s) => {
                      const fromName = resolveMemberName(s.fromMemberId);
                      const toName = resolveMemberName(s.toMemberId);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className="dashboard-activity-row"
                          onClick={() => onOpenSettlements(s.groupId)}
                        >
                          <span className="dashboard-activity-date tabular-currency">
                            {formatEpochShortDate(s.confirmedAt)}
                          </span>
                          <div className="dashboard-activity-meta">
                            <span className="dashboard-activity-title">
                              {`${fromName} paid ${toName}`}
                            </span>
                            <span className="dashboard-activity-sub">
                              {s.upiRef ? `RRN: ${s.upiRef}` : "Settlement"}
                            </span>
                          </div>
                          <span className="dashboard-activity-amount tabular-currency">
                            {formatCurrencyAmount(s.amountMinor, s.currency)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      ) : (
        <div className="dashboard-workspace-grid">
          {/* Left Card: Active Groups */}
          <section
            className="surface-card dashboard-panel"
            aria-label="Active Groups"
          >
            <div className="dashboard-card-header">
              <div>
                <h2 className="dashboard-card-title">Active Groups</h2>
                <p className="dashboard-card-sub">
                  {`${vm.activeGroupCards.length} active ${vm.activeGroupCards.length === 1 ? "group" : "groups"}`}
                </p>
              </div>
              <button
                type="button"
                className="dashboard-link-btn"
                onClick={() => onOpenFriendsGroups()}
              >
                {`See all (${vm.activeGroupCards.length})`}
              </button>
            </div>

            {vm.activeGroupCards.length === 0 ? (
              <div className="dashboard-card-empty">No active groups yet.</div>
            ) : (
              <div className="dashboard-list">
                {vm.activeGroupCards.map((card) => {
                  const balanceEntries = Object.entries(
                    card.myBalancesByCurrency,
                  ).filter(([, net]) => net !== 0);
                  const isCopied = copiedGroupId === card.group.id;

                  return (
                    <article
                      key={card.group.id}
                      className="dashboard-group-row"
                    >
                      <div className="dashboard-group-top">
                        <button
                          type="button"
                          className="dashboard-group-name-btn"
                          onClick={() => onOpenFriendsGroups(card.group.id)}
                        >
                          {card.group.name}
                        </button>
                        <div className="dashboard-group-balances">
                          {balanceEntries.length === 0 ? (
                            <span className="balance-pill is-settled">
                              Settled
                            </span>
                          ) : (
                            balanceEntries.map(([currency, net]) => (
                              <span
                                key={currency}
                                className={
                                  net > 0
                                    ? "balance-pill is-credit tabular-currency"
                                    : "balance-pill is-debit tabular-currency"
                                }
                              >
                                {formatCurrencyAmount(net, currency, {
                                  signed: true,
                                })}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="dashboard-group-meta">
                        {`${card.memberCount} members · ${card.group.currency}`}
                      </div>

                      <div className="dashboard-group-actions">
                        <button
                          type="button"
                          className="btn-secondary dashboard-mini-btn"
                          onClick={() =>
                            void handleCopyGroupSummary(card.group.id)
                          }
                        >
                          {isCopied ? (
                            <Check size={13} strokeWidth={1.75} />
                          ) : (
                            <Copy size={13} strokeWidth={1.5} />
                          )}
                          <span>{isCopied ? "Copied" : "Copy Summary"}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-secondary dashboard-mini-btn"
                          onClick={() => onOpenSettlements(card.group.id)}
                        >
                          <ArrowLeftRight size={13} strokeWidth={1.5} />
                          <span>Settle</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Card: Recent Activity */}
          <section
            className="surface-card dashboard-panel"
            aria-label="Recent Activity"
          >
            <div className="dashboard-card-header">
              <div>
                <h2 className="dashboard-card-title">Recent Activity</h2>
                <p className="dashboard-card-sub">Latest activity feed</p>
              </div>
              <button
                type="button"
                className="dashboard-link-btn"
                onClick={() => onOpenExpenses()}
              >
                View all
              </button>
            </div>

            {recentItems.length === 0 ? (
              <div className="dashboard-card-empty">
                No recorded activity yet.
              </div>
            ) : (
              <div className="dashboard-list">
                {recentItems.map((item) => {
                  const impactMinor = item.myImpactMinor;
                  const displayAmount =
                    item.kind === "expense" && impactMinor !== null
                      ? formatCurrencyAmount(impactMinor, item.currency, {
                          signed: impactMinor !== 0,
                        })
                      : formatCurrencyAmount(item.amountMinor, item.currency);

                  const amountClass =
                    item.kind === "expense" && impactMinor !== null
                      ? impactMinor > 0
                        ? "dashboard-activity-amount is-credit tabular-currency"
                        : impactMinor < 0
                          ? "dashboard-activity-amount is-debit tabular-currency"
                          : "dashboard-activity-amount tabular-currency"
                      : "dashboard-activity-amount tabular-currency";

                  return (
                    <button
                      key={`${item.kind}:${item.id}`}
                      type="button"
                      className="dashboard-activity-row"
                      onClick={() => {
                        if (item.kind === "expense") {
                          onOpenExpenses(item.id);
                        } else {
                          onOpenSettlements(item.groupId);
                        }
                      }}
                    >
                      <span className="dashboard-activity-date tabular-currency">
                        {formatShortDate(item.date)}
                      </span>
                      <div className="dashboard-activity-meta">
                        <span className="dashboard-activity-title">
                          {item.title}
                        </span>
                        <span className="dashboard-activity-sub">
                          {item.subtitle}
                        </span>
                      </div>
                      <span className={amountClass}>{displayAmount}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

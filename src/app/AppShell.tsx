import {
  AlertTriangle,
  ArrowLeftRight,
  Database,
  Home,
  Plus,
  Receipt,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { DashboardPage } from "../modules/dashboard/DashboardPage";
import { ExpenseFormModal } from "../modules/expenses/components/ExpenseFormModal";
import type { Expense } from "../database/types";
import { BrandMark } from "./components/BrandMark";
import { ProfileModal, type ProfileFormValues } from "./components/ProfileModal";
import { useLedger } from "./providers/LedgerProvider";

const FriendsGroupsView = lazy(() =>
  import("../modules/friends/components/FriendsGroupsView").then((m) => ({
    default: m.FriendsGroupsView,
  })),
);
const ExpensesPage = lazy(() =>
  import("../modules/expenses/ExpensesPage").then((m) => ({
    default: m.ExpensesPage,
  })),
);
const SettlementsPage = lazy(() =>
  import("../modules/settlements/SettlementsPage").then((m) => ({
    default: m.SettlementsPage,
  })),
);
const SettingsView = lazy(() =>
  import("./components/SettingsView").then((m) => ({
    default: m.SettingsView,
  })),
);

export type AppRoute =
  | "dashboard"
  | "friends-groups"
  | "expenses"
  | "settlements"
  | "settings";

interface NavItem {
  id: AppRoute;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: "dashboard", label: "Dashboard", mobileLabel: "Home", icon: Home },
  {
    id: "friends-groups",
    label: "Friends & Groups",
    mobileLabel: "Groups",
    icon: Users,
  },
  { id: "expenses", label: "Expenses", mobileLabel: "Expenses", icon: Receipt },
  {
    id: "settlements",
    label: "Settlements",
    mobileLabel: "Settle",
    icon: ArrowLeftRight,
  },
  { id: "settings", label: "Settings", mobileLabel: "Settings", icon: Settings },
];

const VALID_ROUTES = new Set<AppRoute>(NAV_ITEMS.map((item) => item.id));

function readRouteFromHash(): AppRoute {
  if (typeof window === "undefined") {
    return "dashboard";
  }
  const raw = window.location.hash.replace(/^#/, "") as AppRoute;
  return VALID_ROUTES.has(raw) ? raw : "dashboard";
}

export function AppShell() {
  const {
    profile,
    isLoading,
    loadError,
    isOnline,
    storageEstimate,
    refreshLedger,
    initializeProfile,
  } = useLedger();

  const [route, setRoute] = useState<AppRoute>(() => readRouteFromHash());
  const [inspectedGroupId, setInspectedGroupId] = useState<string | undefined>(
    undefined,
  );
  const [friendsDefaultGroupId, setFriendsDefaultGroupId] = useState<
    string | undefined
  >(undefined);
  const [friendsResetKey, setFriendsResetKey] = useState(0);
  const [expenseDefaultId, setExpenseDefaultId] = useState<string | undefined>(
    undefined,
  );
  const [expenseResetKey, setExpenseResetKey] = useState(0);
  const [settlementDefaultGroupId, setSettlementDefaultGroupId] = useState<
    string | undefined
  >(undefined);
  const [settlementResetKey, setSettlementResetKey] = useState(0);
  const [expenseModal, setExpenseModal] = useState<{
    isOpen: boolean;
    defaultGroupId?: string | undefined;
    editingExpense?: Expense | null | undefined;
  }>({ isOpen: false });

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(readRouteFromHash());
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  function navigateTo(nextRoute: AppRoute): void {
    setRoute(nextRoute);
    if (typeof window !== "undefined") {
      window.location.hash = `#${nextRoute}`;
    }
  }

  const activeNav =
    NAV_ITEMS.find((item) => item.id === route) ?? NAV_ITEMS[0]!;

  const storagePillText =
    storageEstimate.usageBytes === null
      ? "Browser Storage · Est. —"
      : `Browser Storage · Est. ${Math.max(0, Math.round(storageEstimate.usageBytes / 1024))} KB`;

  async function handleOnboardingSubmit(
    values: ProfileFormValues,
  ): Promise<void> {
    await initializeProfile({
      displayName: values.displayName,
      defaultCurrency: values.defaultCurrency,
      ...(values.upiVpa !== undefined ? { upiVpa: values.upiVpa } : {}),
    });
  }

  function openAddExpenseModal(defaultGroupId?: string): void {
    setExpenseModal({
      isOpen: true,
      defaultGroupId,
      editingExpense: null,
    });
  }

  function openEditExpenseModal(expense: Expense): void {
    setExpenseModal({
      isOpen: true,
      editingExpense: expense,
    });
  }

  let mainContent: ReactNode;
  switch (route) {
    case "dashboard":
      mainContent = (
        <DashboardPage
          onAddExpense={() => openAddExpenseModal()}
          onOpenFriendsGroups={(groupId) => {
            setFriendsDefaultGroupId(groupId);
            setFriendsResetKey((prev) => prev + 1);
            navigateTo("friends-groups");
          }}
          onOpenExpenses={(expenseId) => {
            setExpenseDefaultId(expenseId);
            setExpenseResetKey((prev) => prev + 1);
            navigateTo("expenses");
          }}
          onOpenSettlements={(groupId) => {
            setSettlementDefaultGroupId(groupId);
            setSettlementResetKey((prev) => prev + 1);
            navigateTo("settlements");
          }}
        />
      );
      break;
    case "friends-groups":
      mainContent = (
        <FriendsGroupsView
          key={friendsResetKey}
          defaultGroupId={friendsDefaultGroupId}
          onAddExpense={(defaultGroupId) => openAddExpenseModal(defaultGroupId)}
          onInspectedGroupChange={setInspectedGroupId}
          onSettleGroup={(groupId) => {
            setSettlementDefaultGroupId(groupId);
            setSettlementResetKey((prev) => prev + 1);
            navigateTo("settlements");
          }}
        />
      );
      break;
    case "expenses":
      mainContent = (
        <ExpensesPage
          key={expenseResetKey}
          defaultExpenseId={expenseDefaultId}
          onAddExpense={() => openAddExpenseModal()}
          onEditExpense={(exp) => openEditExpenseModal(exp)}
        />
      );
      break;
    case "settlements":
      mainContent = (
        <SettlementsPage
          key={settlementResetKey}
          defaultGroupId={settlementDefaultGroupId}
        />
      );
      break;
    case "settings":
      mainContent = <SettingsView />;
      break;
  }

  return (
    <div className="app-shell">
      {/* Desktop Left Sidebar */}
      <aside className="desktop-sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <BrandMark size={24} />
          <span className="brand-wordmark">Untangle</span>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === route;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  if (item.id === "friends-groups") {
                    setFriendsDefaultGroupId(undefined);
                    setFriendsResetKey((prev) => prev + 1);
                  } else if (item.id === "expenses") {
                    setExpenseDefaultId(undefined);
                    setExpenseResetKey((prev) => prev + 1);
                  } else if (item.id === "settlements") {
                    setSettlementDefaultGroupId(undefined);
                    setSettlementResetKey((prev) => prev + 1);
                  }
                  navigateTo(item.id);
                }}
                className={isActive ? "sidebar-link is-active" : "sidebar-link"}
                aria-current={isActive ? "page" : undefined}
              >
                <Icon size={18} strokeWidth={1.5} />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="storage-pill tabular-currency">
            <Database size={14} strokeWidth={1.5} />
            <span>{storagePillText}</span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        {/* Desktop Top Header */}
        <header className="desktop-header">
          <div className="header-left">
            <h1 className="desktop-page-title">{activeNav.label}</h1>
            <span
              className={
                isOnline ? "status-pill is-online" : "status-pill is-offline"
              }
            >
              <span className="status-pill-dot" aria-hidden="true" />
              <span>{isOnline ? "Offline Ready" : "Offline Mode"}</span>
            </span>
          </div>

          <div className="header-right">
            <button
              type="button"
              className="btn-primary header-cta"
              onClick={() =>
                openAddExpenseModal(
                  route === "friends-groups" ? inspectedGroupId : undefined,
                )
              }
            >
              <Plus size={16} strokeWidth={2} />
              <span>Add Expense</span>
            </button>
          </div>
        </header>

        {/* Mobile Compact Top Bar */}
        <header className="mobile-header">
          <div className="mobile-header-left">
            <BrandMark size={22} />
            <div className="mobile-title-stack">
              <h1 className="mobile-page-title">{activeNav.label}</h1>
              <span
                className={
                  isOnline
                    ? "mobile-status is-online"
                    : "mobile-status is-offline"
                }
              >
                <span className="status-pill-dot" aria-hidden="true" />
                <span>{isOnline ? "Offline Ready" : "Offline Mode"}</span>
              </span>
            </div>
          </div>

          {route !== "settings" && (
            <button
              type="button"
              className="btn-primary mobile-cta"
              onClick={() =>
                openAddExpenseModal(
                  route === "friends-groups" ? inspectedGroupId : undefined,
                )
              }
            >
              <Plus size={15} strokeWidth={2} />
              <span>Add</span>
            </button>
          )}
        </header>

        <main className="main-content">
          {loadError ? (
            <section className="surface-card placeholder-card" role="alert">
              <div className="placeholder-icon-wrap" aria-hidden="true">
                <AlertTriangle size={22} strokeWidth={1.5} />
              </div>
              <h2 className="placeholder-title">Unable to load local data</h2>
              <p className="placeholder-copy">{loadError}</p>
              <button
                type="button"
                className="btn-primary empty-add-btn"
                onClick={() => void refreshLedger().catch(() => {})}
              >
                Retry
              </button>
            </section>
          ) : (
            <Suspense
              fallback={
                <div className="surface-card route-loading-card">
                  Loading...
                </div>
              }
            >
              {mainContent}
            </Suspense>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === route;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              onClick={(e) => {
                e.preventDefault();
                if (item.id === "friends-groups") {
                  setFriendsDefaultGroupId(undefined);
                  setFriendsResetKey((prev) => prev + 1);
                } else if (item.id === "expenses") {
                  setExpenseDefaultId(undefined);
                  setExpenseResetKey((prev) => prev + 1);
                } else if (item.id === "settlements") {
                  setSettlementDefaultGroupId(undefined);
                  setSettlementResetKey((prev) => prev + 1);
                }
                navigateTo(item.id);
              }}
              className={
                isActive ? "mobile-nav-tab is-active" : "mobile-nav-tab"
              }
              aria-current={isActive ? "page" : undefined}
            >
              <Icon size={20} strokeWidth={1.6} />
              <span>{item.mobileLabel}</span>
            </a>
          );
        })}
      </nav>

      {/* First-Run Guest Profile Onboarding Modal */}
      {!isLoading && loadError === null && profile === null && (
        <ProfileModal mode="create" onSubmit={handleOnboardingSubmit} />
      )}

      {/* Add / Edit Expense Modal */}
      {expenseModal.isOpen && (
        <ExpenseFormModal
          defaultGroupId={expenseModal.defaultGroupId}
          editingExpense={expenseModal.editingExpense}
          onClose={() => setExpenseModal({ isOpen: false })}
        />
      )}
    </div>
  );
}

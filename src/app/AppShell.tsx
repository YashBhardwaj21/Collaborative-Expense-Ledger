import { AlertTriangle, Plus } from "lucide-react";
import home from "../assets/icons/individual/home.svg";
import homeActive from "../assets/icons/individual/home-active.svg";
import users from "../assets/icons/individual/users.svg";
import usersActive from "../assets/icons/individual/users-active.svg";
import expensesIcon from "../assets/icons/individual/list.svg";
import expensesActive from "../assets/icons/individual/list-active.svg";
import transfer from "../assets/icons/individual/transfer.svg";
import transferActive from "../assets/icons/individual/transfer-active.svg";
import settings from "../assets/icons/individual/settings.svg";
import settingsActive from "../assets/icons/individual/settings-active.svg";
import sparkle from "../assets/illustrations/custom/title-sparkle.svg";
import receipt from "../assets/illustrations/custom/receipt.svg";
import plane from "../assets/illustrations/custom/plane.svg";
import portraitTwo from "../assets/avatars/notionists/notionist-02.svg";
import portraitThree from "../assets/avatars/notionists/notionist-03.svg";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { DashboardPage } from "../modules/dashboard/DashboardPage";
import { ExpenseFormModal } from "../modules/expenses/components/ExpenseFormModal";
import type { Expense } from "../database/types";
import { Avatar } from "../shared/ui/LedgerAvatar";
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
  icon: string;
  activeIcon: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: "dashboard", label: "Dashboard", mobileLabel: "Home", icon: home, activeIcon: homeActive },
  {
    id: "friends-groups",
    label: "Friends & Groups",
    mobileLabel: "Groups",
    icon: users, activeIcon: usersActive,
  },
  { id: "expenses", label: "Expenses", mobileLabel: "Expenses", icon: expensesIcon, activeIcon: expensesActive },
  {
    id: "settlements",
    label: "Settlements",
    mobileLabel: "Settle",
    icon: transfer, activeIcon: transferActive,
  },
  { id: "settings", label: "Settings", mobileLabel: "Settings", icon: settings, activeIcon: settingsActive },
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
    hasLoadedOnce,
    loadError,
    refreshError,
    isOnline,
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
  const [openGroupCreator, setOpenGroupCreator] = useState(false);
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
      setInspectedGroupId(undefined);
      setFriendsDefaultGroupId(undefined);
      setOpenGroupCreator(false);
      setExpenseDefaultId(undefined);
      setSettlementDefaultGroupId(undefined);
      setFriendsResetKey((key) => key + 1);
      setExpenseResetKey((key) => key + 1);
      setSettlementResetKey((key) => key + 1);
      setRoute(readRouteFromHash());
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  function navigateTo(nextRoute: AppRoute): void {
    setRoute(nextRoute);
    if (typeof window !== "undefined" && window.location.hash !== `#${nextRoute}`) {
      window.history.pushState(null, "", `#${nextRoute}`);
    }
  }

  const activeNav =
    NAV_ITEMS.find((item) => item.id === route) ?? NAV_ITEMS[0]!;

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
          onCreateFirstGroup={() => {
            setFriendsDefaultGroupId(undefined);
            setOpenGroupCreator(true);
            setFriendsResetKey((key) => key + 1);
            navigateTo("friends-groups");
          }}
          onOpenFriendsGroups={(groupId) => {
            setOpenGroupCreator(false);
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
          openGroupCreator={openGroupCreator}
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
      mainContent = null;
      break;
    case "settings":
      mainContent = <SettingsView />;
      break;
  }

  return (
    <div className="app-shell">
      {/* Desktop navigation */}
      <aside className="desktop-sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <BrandMark size={24} />
          <span className="brand-wordmark">Untangle</span>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const isActive = item.id === route;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  if (item.id === "friends-groups") {
                    setFriendsDefaultGroupId(undefined);
                    setOpenGroupCreator(false);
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
                <img className="route-icon" src={isActive ? item.activeIcon : item.icon} alt="" />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="nav-actions">
          <div className="header-left">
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
            {profile && (
              <button className="profile-nav-button" type="button" aria-label="Local profile" onClick={() => navigateTo("settings")}>
                <Avatar name={profile.displayName} seed={profile.id} />
              </button>
            )}
          </div>
        </div>
      </aside>

      <div className="main-column">
        {/* Mobile Compact Top Bar */}
        <header className="mobile-header">
          <div className="mobile-header-left">
            <BrandMark size={22} />
            <div className="mobile-title-stack">
              <span className="mobile-page-title">{activeNav.label}</span>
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

          <button
            type="button"
            className="btn-primary mobile-cta"
            aria-label="Add"
            onClick={() =>
              openAddExpenseModal(
                route === "friends-groups" ? inspectedGroupId : undefined,
              )
            }
          >
            <Plus size={15} strokeWidth={2} />
          </button>
        </header>

        <main className="main-content">
          <div className="ledger-page-heading">
            <h1>{activeNav.label}</h1>
            {route === "dashboard" && <img className="title-doodle title-sparkle" src={sparkle} alt="" />}
            {route === "expenses" && <img className="title-doodle title-receipt" src={receipt} alt="" />}
            {route === "settlements" && <img className="title-doodle title-plane" src={plane} alt="" />}
            {route === "friends-groups" && (
              <span className="title-friends" aria-hidden="true">
                <img src={portraitTwo} alt="" />
                <img src={portraitThree} alt="" />
              </span>
            )}
          </div>
          {hasLoadedOnce && refreshError !== null && (
            <section className="upi-confirm-strip" role="alert">
              <p>{refreshError}</p>
              <button type="button" className="btn-secondary" onClick={() => void refreshLedger().catch(() => {})}>
                Retry Refresh
              </button>
            </section>
          )}
          {isLoading && !hasLoadedOnce ? (
            <div className="ledger-skeleton" role="status" aria-label="Loading local ledger">
              <div /><div /><div /><div />
            </div>
          ) : !hasLoadedOnce && loadError !== null ? (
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
              <SettlementsPage
                active={route === "settlements"}
                resetKey={settlementResetKey}
                defaultGroupId={settlementDefaultGroupId}
              />
            </Suspense>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const isActive = item.id === route;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              onClick={(e) => {
                e.preventDefault();
                if (item.id === "friends-groups") {
                  setFriendsDefaultGroupId(undefined);
                  setOpenGroupCreator(false);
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
              <img className="route-icon" src={isActive ? item.activeIcon : item.icon} alt="" />
              <span>{item.mobileLabel}</span>
            </a>
          );
        })}
      </nav>

      {/* First-Run Guest Profile Onboarding Modal */}
      {hasLoadedOnce && !isLoading && loadError === null && profile === null && (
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

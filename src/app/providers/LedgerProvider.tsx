import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useToast } from "./ToastProvider";
import { localLedgerApi } from "../../api/localLedgerApi";
import { localSyncAdapter, type SyncAdapter } from "../../api/syncPort";
import type { ApiResult, LedgerApi, ProfileDefaults, ProfilePatch } from "../../api/types";
import type {
  Expense,
  Friend,
  Group,
  LocalProfile,
  Settlement,
} from "../../database/types";
import {
  calculateCrossGroupFriendBalances,
  type CrossGroupFriendBalancesResult,
} from "../../modules/balances";
import {
  type PersistentStorageStatus,
  type StorageEstimateResult,
} from "../../shared/storage/persistence";

export interface LedgerContextValue {
  api: LedgerApi;
  commit: <T>(write: () => Promise<T>, onCommitted?: (data: T) => void) => Promise<ApiResult<T>>;
  mutate: <T>(write: () => Promise<T>) => Promise<T>;
  profile: LocalProfile | null;
  friends: Friend[];
  archivedFriends: Friend[];
  allFriends: Friend[];
  groups: Group[];
  deletedGroups: Group[];
  expenses: Expense[];
  deletedExpenses: Expense[];
  settlements: Settlement[];
  crossGroupSummary: CrossGroupFriendBalancesResult;
  isLoading: boolean;
  hasLoadedOnce: boolean;
  loadError: string | null;
  refreshError: string | null;
  isOnline: boolean;
  storagePersistence: PersistentStorageStatus | null;
  storageEstimate: StorageEstimateResult;
  refreshLedger: (options?: { broadcast?: boolean }) => Promise<void>;
  initializeProfile: (defaults: ProfileDefaults) => Promise<LocalProfile>;
  saveProfilePatch: (patch: ProfilePatch) => Promise<LocalProfile>;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

export function LedgerProvider({
  children,
  api = localLedgerApi,
  sync = localSyncAdapter,
}: { children: ReactNode; api?: LedgerApi; sync?: SyncAdapter }) {
  const announce = useToast();
  const [profile, setProfile] = useState<LocalProfile | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [archivedFriends, setArchivedFriends] = useState<Friend[]>([]);
  const [allFriends, setAllFriends] = useState<Friend[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [deletedGroups, setDeletedGroups] = useState<Group[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [deletedExpenses, setDeletedExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [storagePersistence, setStoragePersistence] =
    useState<PersistentStorageStatus | null>(null);
  const [storageEstimate, setStorageEstimate] = useState<StorageEstimateResult>(
    {
      usageBytes: null,
      quotaBytes: null,
      isEstimate: true,
    },
  );

  const refreshGenRef = useRef(0);
  const latestRefreshPromiseRef = useRef<Promise<void> | null>(null);

  const refreshLedger = useCallback(async (options?: { broadcast?: boolean }): Promise<void> => {
    if (options?.broadcast) {
      channelRef.current?.postMessage("ledger-changed");
    }
    const generation = ++refreshGenRef.current;

    const runPromise = (async () => {
      try {
        const [snapshot, estimate] = await Promise.all([
          api.loadSnapshot(),
          api.getStorageStatus(),
        ]);

        if (generation !== refreshGenRef.current) {
          return;
        }

        setLoadError(null);
        setRefreshError(null);
        hasLoadedRef.current = true;
        setHasLoadedOnce(true);
        setProfile(snapshot.profile ?? null);
        setFriends(snapshot.friends);
        setArchivedFriends(snapshot.archivedFriends);
        setAllFriends(snapshot.allFriends);
        setGroups(snapshot.groups);
        setDeletedGroups(snapshot.deletedGroups);
        setExpenses(snapshot.expenses);
        setDeletedExpenses(snapshot.deletedExpenses);
        setSettlements(snapshot.settlements);
        setStorageEstimate(estimate);
      } catch (error) {
        if (generation === refreshGenRef.current) {
          const setError = hasLoadedRef.current ? setRefreshError : setLoadError;
          setError(
            error instanceof Error
              ? error.message
              : "Failed to load local storage.",
          );
          throw error;
        }
      }
    })();

    latestRefreshPromiseRef.current = runPromise;

    await runPromise;
    while (generation !== refreshGenRef.current && latestRefreshPromiseRef.current) {
      const nextPromise = latestRefreshPromiseRef.current;
      const observedGen = refreshGenRef.current;
      await nextPromise;
      if (observedGen === refreshGenRef.current) {
        break;
      }
    }
  }, [api]);

  useEffect(() => sync.subscribe(() => {
    void refreshLedger().catch(() => {});
  }), [sync, refreshLedger]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("untangle-ledger");
    channelRef.current = channel;
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === "ledger-changed") {
        void refreshLedger().catch(() => {});
      }
    };
    return () => {
      channelRef.current = null;
      channel.close();
    };
  }, [refreshLedger]);

  useEffect(() => {
    let active = true;

    async function bootstrap(): Promise<void> {
      try {
        const [persistedStatus] = await Promise.all([
          api.requestPersistence(),
          refreshLedger(),
        ]);
        if (active) {
          setStoragePersistence(persistedStatus);
        }
      } catch {
        // refreshLedger publishes the error for the current generation.
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void bootstrap();

    return () => {
      active = false;
    };
  }, [api, refreshLedger]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const commit = useCallback(async <T,>(
    write: () => Promise<T>,
    onCommitted?: (data: T) => void,
  ): Promise<ApiResult<T>> => {
    let data: T;
    try {
      data = await write();
    } catch (error) {
      return { committed: false, error };
    }

    onCommitted?.(data);
    announce("Changes saved locally.");
    void sync.notifyCommitted().catch(() => {});
    try {
      await refreshLedger({ broadcast: true });
      return { committed: true, data, refreshError: null };
    } catch (error) {
      return {
        committed: true, data,
        refreshError: error instanceof Error ? error : new Error("Unable to refresh the ledger."),
      };
    }
  }, [refreshLedger, sync, announce]);

  const mutate = useCallback(async <T,>(write: () => Promise<T>): Promise<T> => {
    const result = await commit(write);
    if (!result.committed) throw result.error;
    return result.data;
  }, [commit]);

  const initializeProfile = useCallback(
    (defaults: ProfileDefaults) => mutate(() => api.getOrInitProfile(defaults)),
    [api, mutate],
  );

  const saveProfilePatch = useCallback(
    (patch: ProfilePatch) => mutate(() => api.updateProfile(patch)),
    [api, mutate],
  );

  const crossGroupSummary = useMemo(
    () =>
      calculateCrossGroupFriendBalances("me", groups, expenses, settlements),
    [groups, expenses, settlements],
  );

  const value = useMemo<LedgerContextValue>(
    () => ({
      profile,
      friends,
      archivedFriends,
      allFriends,
      groups,
      deletedGroups,
      expenses,
      deletedExpenses,
      settlements,
      crossGroupSummary,
      isLoading,
      hasLoadedOnce,
      loadError,
      refreshError,
      isOnline,
      storagePersistence,
      storageEstimate,
      refreshLedger,
      api,
      commit,
      mutate,
      initializeProfile,
      saveProfilePatch,
    }),
    [
      profile,
      friends,
      archivedFriends,
      allFriends,
      groups,
      deletedGroups,
      expenses,
      deletedExpenses,
      settlements,
      crossGroupSummary,
      isLoading,
      hasLoadedOnce,
      loadError,
      refreshError,
      isOnline,
      storagePersistence,
      storageEstimate,
      refreshLedger,
      api,
      commit,
      mutate,
      initializeProfile,
      saveProfilePatch,
    ],
  );

  return (
    <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>
  );
}

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) {
    throw new Error("useLedger must be used inside LedgerProvider");
  }
  return ctx;
}

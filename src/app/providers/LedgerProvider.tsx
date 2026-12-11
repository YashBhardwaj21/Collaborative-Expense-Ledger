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
import {
  listActiveExpenses,
  listDeletedExpenses,
} from "../../database/repositories/expenseRepo";
import {
  listActiveFriends,
  listAllFriends,
  listArchivedFriends,
} from "../../database/repositories/friendRepo";
import {
  listActiveGroups,
  listDeletedGroups,
} from "../../database/repositories/groupRepo";
import {
  getOrInitProfile,
  getProfile,
  updateProfile,
  type ProfileDefaults,
  type ProfilePatch,
} from "../../database/repositories/profileRepo";
import { listActiveSettlements } from "../../database/repositories/settlementRepo";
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
  getStorageEstimate,
  requestPersistentStorage,
  type PersistentStorageStatus,
  type StorageEstimateResult,
} from "../../shared/storage/persistence";

export interface LedgerContextValue {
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
  loadError: string | null;
  isOnline: boolean;
  storagePersistence: PersistentStorageStatus | null;
  storageEstimate: StorageEstimateResult;
  refreshLedger: () => Promise<void>;
  initializeProfile: (defaults: ProfileDefaults) => Promise<LocalProfile>;
  saveProfilePatch: (patch: ProfilePatch) => Promise<LocalProfile>;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

export function LedgerProvider({ children }: { children: ReactNode }) {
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

  const refreshLedger = useCallback(async () => {
    const generation = ++refreshGenRef.current;

    try {
      const [
        loadedProfile,
        loadedFriends,
        loadedArchivedFriends,
        loadedAllFriends,
        loadedGroups,
        loadedDeletedGroups,
        loadedExpenses,
        loadedDeletedExpenses,
        loadedSettlements,
        estimate,
      ] = await Promise.all([
        getProfile(),
        listActiveFriends(),
        listArchivedFriends(),
        listAllFriends(),
        listActiveGroups(),
        listDeletedGroups(),
        listActiveExpenses(),
        listDeletedExpenses(),
        listActiveSettlements(),
        getStorageEstimate(),
      ]);

      if (generation !== refreshGenRef.current) {
        return;
      }

      setLoadError(null);
      setProfile(loadedProfile ?? null);
      setFriends(loadedFriends);
      setArchivedFriends(loadedArchivedFriends);
      setAllFriends(loadedAllFriends);
      setGroups(loadedGroups);
      setDeletedGroups(loadedDeletedGroups);
      setExpenses(loadedExpenses);
      setDeletedExpenses(loadedDeletedExpenses);
      setSettlements(loadedSettlements);
      setStorageEstimate(estimate);
    } catch (error) {
      if (generation === refreshGenRef.current) {
        setLoadError(
          error instanceof Error
            ? error.message
            : "Failed to load local storage.",
        );
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap(): Promise<void> {
      try {
        const [persistedStatus] = await Promise.all([
          requestPersistentStorage(),
          refreshLedger(),
        ]);
        if (active) {
          setStoragePersistence(persistedStatus);
        }
      } catch (error) {
        if (active) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Failed to load local storage.",
          );
        }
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
  }, [refreshLedger]);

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

  const initializeProfile = useCallback(
    async (defaults: ProfileDefaults): Promise<LocalProfile> => {
      const created = await getOrInitProfile(defaults);
      await refreshLedger();
      return created;
    },
    [refreshLedger],
  );

  const saveProfilePatch = useCallback(
    async (patch: ProfilePatch): Promise<LocalProfile> => {
      const updated = await updateProfile(patch);
      await refreshLedger();
      return updated;
    },
    [refreshLedger],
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
      loadError,
      isOnline,
      storagePersistence,
      storageEstimate,
      refreshLedger,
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
      loadError,
      isOnline,
      storagePersistence,
      storageEstimate,
      refreshLedger,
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

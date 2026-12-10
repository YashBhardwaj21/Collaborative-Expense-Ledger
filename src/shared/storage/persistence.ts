export type PersistentStorageStatus = "granted" | "denied" | "unsupported";

export interface StorageEstimateResult {
  usageBytes: number | null;
  quotaBytes: number | null;
  isEstimate: true;
}

/**
 * Requests persistent browser storage so IndexedDB data is less likely to be evicted.
 */
export async function requestPersistentStorage(): Promise<PersistentStorageStatus> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.persist !== "function"
  ) {
    return "unsupported";
  }

  try {
    const granted = await navigator.storage.persist();
    return granted ? "granted" : "denied";
  } catch {
    return "denied";
  }
}

/**
 * Returns the browser's storage usage and quota estimate with graceful fallback.
 */
export async function getStorageEstimate(): Promise<StorageEstimateResult> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== "function"
  ) {
    return {
      usageBytes: null,
      quotaBytes: null,
      isEstimate: true,
    };
  }

  try {
    const estimate = await navigator.storage.estimate();
    return {
      usageBytes: typeof estimate.usage === "number" ? estimate.usage : null,
      quotaBytes: typeof estimate.quota === "number" ? estimate.quota : null,
      isEstimate: true,
    };
  } catch {
    return {
      usageBytes: null,
      quotaBytes: null,
      isEstimate: true,
    };
  }
}

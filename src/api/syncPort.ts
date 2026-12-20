export interface SyncAdapter {
  notifyCommitted(): Promise<void>;
  subscribe(onLedgerChanged: () => void): () => void;
}

export const localSyncAdapter: SyncAdapter = {
  async notifyCommitted() {},
  subscribe: () => () => {},
};

import plant from "../../assets/illustrations/open-doodles/plant.svg";
import { useToast } from "../providers/ToastProvider";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Pencil,
  Upload,
} from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import {
  type BackupRecordCounts,
  type SplitLocalBackup,
} from "../../database/backupSchemas";
import { BackupValidationError } from "../../api/errors";
import { downloadText } from "../../shared/ui/download";
import { Avatar } from "../../shared/ui/LedgerAvatar";
import { useLedger } from "../providers/LedgerProvider";
import { ProfileModal, type ProfileFormValues } from "./ProfileModal";

import { MAX_BACKUP_FILE_BYTES, serializeBackup } from "../../shared/ui/backupExport";

const CURRENCY_DISPLAY: Readonly<Record<string, string>> = {
  INR: "INR (₹)",
  USD: "USD ($)",
  EUR: "EUR (€)",
  GBP: "GBP (£)",
  CAD: "CAD (C$)",
  JPY: "JPY (¥)",
  KRW: "KRW (₩)",
  CLP: "CLP",
  KWD: "KWD (KD)",
  BHD: "BHD (BD)",
  OMR: "OMR",
  TND: "TND (DT)",
};

export function formatStorageKb(usageBytes: number | null): string {
  if (usageBytes === null) {
    return "Unavailable";
  }
  const kb = Math.max(0, Math.round(usageBytes / 1024));
  return `${kb} KB`;
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SettingsView() {
  const announce = useToast();
  const { api, commit,
    profile,
    allFriends,
    groups,
    expenses,
    isOnline,
    storagePersistence,
    storageEstimate,
    refreshLedger,
    refreshError,
    saveProfilePatch,
  } = useLedger();
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectionGenRef = useRef(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [importRefreshFailed, setImportRefreshFailed] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingPreview, setPendingPreview] = useState<{
    gen: number;
    backup: SplitLocalBackup;
    counts: BackupRecordCounts;
  } | null>(null);
  const [pendingConfirmGen, setPendingConfirmGen] = useState<number | null>(
    null,
  );
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const persistenceLabel =
    storagePersistence === "granted"
      ? "Granted"
      : storagePersistence === "denied"
        ? "Denied"
        : "Unsupported";

  const usageText =
    storageEstimate.usageBytes === null
      ? "Unavailable"
      : `${formatStorageKb(storageEstimate.usageBytes)} (browser estimate)`;

  async function handleSaveProfile(values: ProfileFormValues): Promise<void> {
    await saveProfilePatch({
      displayName: values.displayName,
      defaultCurrency: values.defaultCurrency,
      upiVpa: values.upiVpa,
    });
    setIsEditingProfile(false);
  }

  async function handleExportJson(): Promise<void> {
    if (isExporting) {
      return;
    }
    setIsExporting(true);
    setExportError(null);
    try {
      const backup = await api.exportBackup();
      downloadText(
        serializeBackup(backup),
        `untangle-backup-${getTodayIsoDate()}.json`,
        "application/json",
      );
      announce("JSON backup downloaded.");
    } catch (error) {
      setExportError(`${error instanceof Error ? error.message : "Export failed."} Please retry the export.`);
    } finally {
      setIsExporting(false);
    }
  }

  function handleExportCsv(): void {
    setExportError(null);
    try {
      const csv = api.exportExpensesCsv({
        meId: profile?.id ?? "me",
        meName: profile?.displayName ?? "You",
        friends: allFriends,
        groups,
        expenses,
      });
      downloadText(
        csv,
        `untangle-expenses-${getTodayIsoDate()}.csv`,
        "text/csv;charset=utf-8",
      );
      announce("Expenses CSV exported.");
    } catch (error) {
      setExportError(`${error instanceof Error ? error.message : "Export failed."} Please retry the export.`);
    }
  }

  async function handleBackupFileSelect(
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const gen = ++selectionGenRef.current;
    const file = event.target.files?.[0];
    setImportErrors([]);
    setImportSuccess(null);
    setPendingConfirmGen(null);
    setPendingPreview(null);

    if (!file) {
      return;
    }

    try {
      if (file.size > MAX_BACKUP_FILE_BYTES) {
        setImportErrors(["Backup exceeds the 25 MB file size limit."]);
        return;
      }
      const text = await file.text();
      if (gen !== selectionGenRef.current) {
        return;
      }
      const parsed: unknown = JSON.parse(text);
      const validation = api.validateBackup(parsed);
      if (gen !== selectionGenRef.current) {
        return;
      }
      if (!validation.ok) {
        setImportErrors(validation.errors);
        return;
      }
      setPendingPreview({
        gen,
        backup: validation.backup,
        counts: validation.counts,
      });
    } catch {
      if (gen !== selectionGenRef.current) {
        return;
      }
      setImportErrors([
        "Could not parse JSON file. Select a valid Untangle backup JSON.",
      ]);
    } finally {
      if (gen === selectionGenRef.current && fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleRunImport(mode: "merge" | "replace"): Promise<void> {
    if (
      !pendingPreview ||
      isImporting ||
      pendingPreview.gen !== selectionGenRef.current
    ) {
      return;
    }
    if (
      mode === "replace" &&
      pendingConfirmGen !== selectionGenRef.current
    ) {
      return;
    }

    setIsImporting(true);
    setImportErrors([]);
    setImportSuccess(null);

    try {
      const result = await commit(() => api.importBackup(pendingPreview.backup, mode));
      if (!result.committed) throw result.error;
      const summary = result.data;
      setImportRefreshFailed(result.refreshError !== null);
      setPendingPreview(null);
      setPendingConfirmGen(null);
      setImportSuccess(
        `Imported: ${summary.added} added, ${summary.updated} updated, ${summary.skipped} skipped`,
      );
    } catch (err) {
      if (err instanceof BackupValidationError) {
        setImportErrors(err.errors);
      } else {
        setImportErrors([
          err instanceof Error ? err.message : "Failed to import backup.",
        ]);
      }
      setIsImporting(false);
      return;
    }
    setIsImporting(false);
  }

  async function refreshAfterImport(): Promise<void> {
    setIsImporting(true);
    setImportRefreshFailed(false);
    try {
      await refreshLedger();
    } catch {
      setImportRefreshFailed(true);
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="settings-grid">
      <div className="settings-stack">
      <section className="surface-card settings-card" aria-label="Local Profile">
        <h2 className="card-heading">Local Profile</h2>

        {profile ? (
          <div className="profile-summary">
            <div className="profile-identity">
              <div className="avatar-circle" aria-hidden="true">
                <Avatar name={profile.displayName} seed={profile.id} />
              </div>
              <div className="profile-name">{profile.displayName}</div>
            </div>

            <dl className="detail-list">
              <div className="detail-row">
                <dt>Default Currency:</dt>
                <dd>
                  {CURRENCY_DISPLAY[profile.defaultCurrency] ??
                    profile.defaultCurrency}
                </dd>
              </div>
              <div className="detail-row">
                <dt>UPI ID:</dt>
                <dd>{profile.upiVpa ? profile.upiVpa : "Not set"}</dd>
              </div>
            </dl>

            {profile.upiVpa && (
              <div>
                <span className="neutral-pill">UPI Added</span>
              </div>
            )}

            <button
              type="button"
              className="btn-secondary edit-profile-btn"
              onClick={() => setIsEditingProfile(true)}
            >
              <Pencil size={15} strokeWidth={1.75} />
              <span>Edit Profile</span>
            </button>
          </div>
        ) : (
          <p className="muted-copy">No local profile configured yet.</p>
        )}
      </section>

      <section
        className="surface-card settings-card settings-vault"
        aria-label="Storage Details"
      >
        <img className="ledger-doodle vault-doodle" src={plant} alt="" />
        <h2 className="card-heading">Local Vault</h2>
        <dl className="detail-list">
          <div className="detail-row">
            <dt>Status:</dt>
            <dd className={isOnline ? "status-inline-ok" : "status-inline-warn"}>
              <span
                className={isOnline ? "status-dot-ok" : "status-dot-warn"}
                aria-hidden="true"
              />
              <span>{isOnline ? "Offline Ready" : "Offline Mode"}</span>
            </dd>
          </div>
          <div className="detail-row">
            <dt>Persistent Storage:</dt>
            <dd>{persistenceLabel}</dd>
          </div>
          <div className="detail-row">
            <dt>Estimated Usage:</dt>
            <dd className="tabular-currency">{usageText}</dd>
          </div>
        </dl>
      </section>

      </div>

      <section
        className="surface-card settings-card settings-backup-card"
        aria-label="Backup & Data Portability"
      >
        <h2 className="card-heading">Backup & Data Portability</h2>
        <p className="muted-copy">
          Export your local ledger as a JSON backup or an expenses CSV, or
          restore from a previous backup file.
        </p>

        <div className="backup-section-block">
          <h3 className="backup-subheading">Export</h3>
          <p className="backup-privacy-note"><Lock size={16} aria-hidden="true" /> Backups are unencrypted local JSON. Store them safely.</p>
          {exportError && <p role="alert">{exportError}</p>}
          <div className="backup-action-row">
            <button
              type="button"
              className="btn-coral-outline backup-btn"
              onClick={() => void handleExportJson()}
              disabled={isExporting}
            >
              <Download size={15} strokeWidth={1.75} />
              <span>
                {isExporting ? "Exporting..." : "Download JSON Backup"}
              </span>
            </button>
            <button
              type="button"
              className="btn-secondary backup-btn"
              onClick={handleExportCsv}
            >
              <FileSpreadsheet size={15} strokeWidth={1.75} />
              <span>Export Expenses CSV</span>
            </button>
          </div>
        </div>

        <div className="backup-section-block">
          <h3 className="backup-subheading">Import / Restore</h3>
          <label className="backup-file-label backup-dropzone">
            <Upload size={15} strokeWidth={1.75} />
            <span>Choose Backup JSON File</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => void handleBackupFileSelect(e)}
              disabled={isImporting}
            />
          </label>

          {importErrors.length > 0 && (
            <div className="backup-error-box" role="alert">
              <p className="backup-error-title">Backup validation failed:</p>
              <ul className="backup-error-list">
                {importErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {importSuccess && (
            <div className="backup-success-box" role="status">
              <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{importSuccess}</span>
            </div>
          )}

          {importRefreshFailed && refreshError !== null && (
            <div className="backup-error-box" role="alert">
              <p>Backup imported locally, but the view failed to refresh.</p>
              <button type="button" className="btn-secondary" disabled={isImporting}
                onClick={() => void refreshAfterImport()}>Retry Refresh</button>
            </div>
          )}
          {pendingPreview && (
            <div className="backup-preview-box">
              <div className="backup-preview-meta">
                <span className="backup-preview-counts tabular-currency">
                  {`${pendingPreview.counts.friends} friends · ${pendingPreview.counts.groups} groups · ${pendingPreview.counts.expenses} expenses · ${pendingPreview.counts.settlements} settlements`}
                </span>
                <span className="backup-preview-date">
                  {`Exported: ${pendingPreview.backup.exportedAt}`}
                </span>
              </div>

              {pendingConfirmGen !== null &&
              pendingConfirmGen === pendingPreview.gen ? (
                <div className="upi-confirm-strip" role="alert">
                  <div className="upi-confirm-warning">
                    <AlertTriangle
                      size={16}
                      strokeWidth={1.75}
                      className="upi-confirm-icon"
                      aria-hidden="true"
                    />
                    <span>
                      This overwrites your current local records. Continue?
                    </span>
                  </div>
                  <div className="backup-action-row">
                    <button
                      type="button"
                      className="btn-danger-solid"
                      onClick={() => void handleRunImport("replace")}
                      disabled={isImporting}
                    >
                      {isImporting ? "Replacing..." : "Confirm Replace"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setPendingConfirmGen(null)}
                      disabled={isImporting}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="backup-action-row">
                  <button
                    type="button"
                    className="btn-primary backup-btn"
                    onClick={() => void handleRunImport("merge")}
                    disabled={isImporting}
                  >
                    {isImporting ? "Importing..." : "Merge Into Current Vault"}
                  </button>
                  <button
                    type="button"
                    className="btn-danger-outline backup-btn"
                    onClick={() => setPendingConfirmGen(pendingPreview.gen)}
                    disabled={isImporting}
                  >
                    Replace Entire Vault
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {isEditingProfile && profile && (
        <ProfileModal
          mode="edit"
          initialProfile={profile}
          onSubmit={handleSaveProfile}
          onClose={() => setIsEditingProfile(false)}
        />
      )}
    </div>
  );
}

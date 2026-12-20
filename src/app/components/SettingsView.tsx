import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Upload,
} from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import {
  type BackupRecordCounts,
  type SplitLocalBackup,
  validateBackupPayload,
} from "../../database/backupSchemas";
import {
  BackupValidationError,
  exportLedgerBackup,
  importLedgerBackup,
} from "../../database/repositories/backupRepo";
import { buildExpensesCsv } from "../../modules/dashboard/csvExport";
import { getInitials } from "../../shared/ui/avatar";
import { useLedger } from "../providers/LedgerProvider";
import { ProfileModal, type ProfileFormValues } from "./ProfileModal";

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

function triggerBrowserDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SettingsView() {
  const {
    profile,
    allFriends,
    groups,
    expenses,
    isOnline,
    storagePersistence,
    storageEstimate,
    refreshLedger,
    saveProfilePatch,
  } = useLedger();
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingPreview, setPendingPreview] = useState<{
    backup: SplitLocalBackup;
    counts: BackupRecordCounts;
  } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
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
    try {
      const backup = await exportLedgerBackup();
      triggerBrowserDownload(
        JSON.stringify(backup, null, 2),
        `untangle-backup-${getTodayIsoDate()}.json`,
        "application/json",
      );
    } finally {
      setIsExporting(false);
    }
  }

  function handleExportCsv(): void {
    const csv = buildExpensesCsv({
      meId: profile?.id ?? "me",
      meName: profile?.displayName ?? "You",
      friends: allFriends,
      groups,
      expenses,
    });
    triggerBrowserDownload(
      csv,
      `untangle-expenses-${getTodayIsoDate()}.csv`,
      "text/csv;charset=utf-8",
    );
  }

  async function handleBackupFileSelect(
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.target.files?.[0];
    setImportErrors([]);
    setImportSuccess(null);
    setConfirmReplace(false);
    setPendingPreview(null);

    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const validation = validateBackupPayload(parsed);
      if (!validation.ok) {
        setImportErrors(validation.errors);
        return;
      }
      setPendingPreview({
        backup: validation.backup,
        counts: validation.counts,
      });
    } catch {
      setImportErrors([
        "Could not parse JSON file. Select a valid Untangle backup JSON.",
      ]);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleRunImport(mode: "merge" | "replace"): Promise<void> {
    if (!pendingPreview || isImporting) {
      return;
    }

    setIsImporting(true);
    setImportErrors([]);
    setImportSuccess(null);

    try {
      const summary = await importLedgerBackup(pendingPreview.backup, mode);
      await refreshLedger();
      setPendingPreview(null);
      setConfirmReplace(false);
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
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="settings-grid">
      <section className="surface-card settings-card" aria-label="Local Profile">
        <h2 className="card-heading">Local Profile</h2>

        {profile ? (
          <div className="profile-summary">
            <div className="profile-identity">
              <div className="avatar-circle" aria-hidden="true">
                {getInitials(profile.displayName)}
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
        className="surface-card settings-card"
        aria-label="Storage Details"
      >
        <h2 className="card-heading">Storage Details</h2>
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
          <label className="backup-file-label">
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

              {confirmReplace ? (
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
                      onClick={() => setConfirmReplace(false)}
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
                    onClick={() => setConfirmReplace(true)}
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

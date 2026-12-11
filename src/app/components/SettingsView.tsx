import { Pencil } from "lucide-react";
import { useState } from "react";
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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "ME";
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase();
}

export function formatStorageKb(usageBytes: number | null): string {
  if (usageBytes === null) {
    return "Unavailable";
  }
  const kb = Math.max(0, Math.round(usageBytes / 1024));
  return `${kb} KB`;
}

export function SettingsView() {
  const {
    profile,
    isOnline,
    storagePersistence,
    storageEstimate,
    saveProfilePatch,
  } = useLedger();
  const [isEditingProfile, setIsEditingProfile] = useState(false);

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

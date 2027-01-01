import type {
  NotificationEventPreferences,
  NotificationPreferences,
  UpdateNotificationPreferencesRequest,
} from "@cartracker/domain";
import { useEffect, useState, type FormEvent } from "react";
import { describeApiError, isAbortError, type ApiClient } from "../api/client.ts";

export interface PreferencesViewProps {
  apiClient: ApiClient;
}

const EVENT_OPTIONS: Array<{
  key: keyof NotificationEventPreferences;
  label: string;
  description: string;
}> = [
  {
    key: "price_decreased",
    label: "Price decreased",
    description: "A tracked listing's price dropped.",
  },
  {
    key: "price_increased",
    label: "Price increased",
    description: "A tracked listing's price went up.",
  },
  {
    key: "listing_unavailable",
    label: "Listing became unavailable",
    description: "A provider explicitly reported a tracked listing unavailable, sold, or removed.",
  },
  {
    key: "new_match",
    label: "New saved-search match",
    description: "A listing matches one of your saved searches for the first time.",
  },
  {
    key: "tracked_listing_changed",
    label: "Other tracked listing changes",
    description: "Other confirmed listing changes from provider refreshes.",
  },
];

export function PreferencesView({ apiClient }: PreferencesViewProps) {
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [emailAddress, setEmailAddress] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveDetails, setSaveDetails] = useState<string[]>([]);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    void reloadToken;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    apiClient
      .getSettings({ signal: controller.signal })
      .then((response) => {
        setPreferences(response.preferences);
        setEmailAddress(response.preferences.emailAddress ?? "");
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setLoadError(describeApiError(error).message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiClient, reloadToken]);

  const toggleEvent = (key: keyof NotificationEventPreferences) => {
    setPreferences((current) =>
      current === null
        ? current
        : {
            ...current,
            events: { ...current.events, [key]: !current.events[key] },
          },
    );
    setSaveMessage(null);
  };

  const toggleChannel = (key: "in_app" | "email") => {
    setPreferences((current) =>
      current === null
        ? current
        : {
            ...current,
            channels: { ...current.channels, [key]: !current.channels[key] },
          },
    );
    setSaveMessage(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (preferences === null) return;
    setSaveError(null);
    setSaveDetails([]);
    setSaveMessage(null);
    setSaving(true);
    const trimmedEmail = emailAddress.trim();
    const request: UpdateNotificationPreferencesRequest = {
      events: preferences.events,
      channels: preferences.channels,
      emailAddress: trimmedEmail.length === 0 ? null : trimmedEmail,
    };
    try {
      const response = await apiClient.updateSettings(request);
      setPreferences(response.preferences);
      setEmailAddress(response.preferences.emailAddress ?? "");
      setSaveMessage("Preferences saved.");
    } catch (error: unknown) {
      const described = describeApiError(error);
      setSaveError(described.message);
      setSaveDetails(described.details);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="page-panel" aria-busy="true">
        <p className="loading-state" role="status">
          Loading notification preferences…
        </p>
      </section>
    );
  }

  if (loadError !== null || preferences === null) {
    return (
      <section className="page-panel">
        <div className="error-state" role="alert">
          <h2>Could not load notification preferences</h2>
          <p>{loadError ?? "The settings response was empty."}</p>
          <button
            type="button"
            className="primary-button"
            onClick={() => setReloadToken((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="page-panel" aria-label="Notification preferences">
      <div className="page-panel-heading">
        <div>
          <h2>Notification preferences</h2>
          <p className="muted-text">
            Choose which confirmed events create notifications and where they are delivered.
          </p>
        </div>
      </div>

      {saveError !== null && (
        <div className="form-errors" role="alert">
          <p>{saveError}</p>
          {saveDetails.length > 0 && (
            <ul>
              {saveDetails.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {saveMessage !== null && (
        <p className="preferences-saved" role="status">
          {saveMessage}
        </p>
      )}

      <form className="preferences-form" onSubmit={handleSubmit} aria-label="Preferences form">
        <fieldset>
          <legend>Events</legend>
          <div className="preferences-options">
            {EVENT_OPTIONS.map((option) => (
              <label key={option.key} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={preferences.events[option.key]}
                  onChange={() => toggleEvent(option.key)}
                />
                <span>
                  <strong>{option.label}</strong>
                  <span className="field-hint">{option.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Channels</legend>
          <div className="preferences-options">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={preferences.channels.in_app}
                onChange={() => toggleChannel("in_app")}
              />
              <span>
                <strong>In-app notifications</strong>
                <span className="field-hint">Shown in CarTracker's notifications view.</span>
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={preferences.channels.email}
                onChange={() => toggleChannel("email")}
              />
              <span>
                <strong>Email notifications</strong>
                <span className="field-hint">
                  Delivered by the background worker when Resend credentials are configured in the
                  worker environment.
                </span>
              </span>
            </label>
          </div>
          <div className="field preferences-email">
            <label htmlFor="preferences-email">Email address</label>
            <input
              id="preferences-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={emailAddress}
              onChange={(event) => {
                setEmailAddress(event.target.value);
                setSaveMessage(null);
              }}
              placeholder="you@example.com"
            />
            <p className="field-hint">
              Required when email notifications are enabled. Leave blank to disable email. Push
              notifications are not implemented yet.
            </p>
          </div>
        </fieldset>

        <div className="form-actions">
          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? "Saving preferences…" : "Save preferences"}
          </button>
        </div>
      </form>
    </section>
  );
}

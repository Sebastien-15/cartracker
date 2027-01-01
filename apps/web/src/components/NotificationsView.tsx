import type { Notification, NotificationListResponse } from "@cartracker/domain";
import { useCallback, useEffect, useState } from "react";
import { describeApiError, isAbortError, type ApiClient } from "../api/client.ts";
import { formatDateTime } from "../search/format.ts";

export interface NotificationsViewProps {
  apiClient: ApiClient;
}

const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  price_decreased: "Price decreased",
  price_increased: "Price increased",
  listing_unavailable: "Listing became unavailable",
  new_match: "New saved-search match",
  tracked_listing_changed: "Tracked listing changed",
};

function notificationLabel(type: string): string {
  return NOTIFICATION_TYPE_LABELS[type] ?? type;
}

function payloadText(payload: Record<string, unknown> | null, key: string): string | null {
  if (payload === null) return null;
  const value = payload[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function notificationDetail(notification: Notification): string | null {
  const vehicle = payloadText(notification.payload, "vehicleLabel");
  if (vehicle !== null) return vehicle;
  const savedSearch = payloadText(notification.payload, "savedSearchName");
  if (savedSearch !== null) return `Saved search: ${savedSearch}`;
  return null;
}

export function NotificationsView({ apiClient }: NotificationsViewProps) {
  const [data, setData] = useState<NotificationListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(() => new Set());
  const [markingAll, setMarkingAll] = useState(false);

  useEffect(() => {
    void reloadToken;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    apiClient
      .listNotifications({ limit: 100 }, { signal: controller.signal })
      .then((response) => {
        setData(response);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setLoadError(describeApiError(error).message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiClient, reloadToken]);

  const updateLocalNotification = useCallback((updated: Notification) => {
    setData((current) => {
      if (current === null) return current;
      const notifications = current.notifications.map((item) =>
        item.id === updated.id ? updated : item,
      );
      return {
        ...current,
        notifications,
        unreadCount: notifications.filter((item) => item.readAt === null).length,
      };
    });
  }, []);

  const handleToggleRead = async (notification: Notification) => {
    setActionError(null);
    setBusyIds((current) => new Set(current).add(notification.id));
    try {
      const response = await apiClient.setNotificationRead(notification.id, {
        read: notification.readAt === null,
      });
      updateLocalNotification(response.notification);
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
    } finally {
      setBusyIds((current) => {
        const next = new Set(current);
        next.delete(notification.id);
        return next;
      });
    }
  };

  const handleMarkAllRead = async () => {
    setActionError(null);
    setMarkingAll(true);
    try {
      const response = await apiClient.markAllNotificationsRead();
      const timestamp = new Date().toISOString();
      setData((current) => {
        if (current === null) return current;
        return {
          ...current,
          unreadCount: response.unreadCount,
          notifications: current.notifications.map((item) => ({
            ...item,
            readAt: item.readAt ?? (response.updated > 0 ? timestamp : null),
          })),
        };
      });
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
    } finally {
      setMarkingAll(false);
    }
  };

  if (loading) {
    return (
      <section className="page-panel" aria-busy="true">
        <p className="loading-state" role="status">
          Loading notifications…
        </p>
      </section>
    );
  }

  if (loadError !== null || data === null) {
    return (
      <section className="page-panel">
        <div className="error-state" role="alert">
          <h2>Could not load notifications</h2>
          <p>{loadError ?? "The notifications response was empty."}</p>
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
    <section className="page-panel" aria-label="Notifications">
      <div className="page-panel-heading">
        <div>
          <h2>Notifications</h2>
          <p className="muted-text">
            {data.unreadCount === 0
              ? "All caught up."
              : `${data.unreadCount} unread notification${data.unreadCount === 1 ? "" : "s"}.`}
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={data.unreadCount === 0 || markingAll}
          onClick={() => {
            void handleMarkAllRead();
          }}
        >
          {markingAll ? "Marking all read…" : "Mark all as read"}
        </button>
      </div>

      {actionError && (
        <p className="inline-error" role="alert">
          {actionError}
        </p>
      )}

      {data.notifications.length === 0 ? (
        <div className="empty-state">
          <p>No notifications yet. Price changes and saved-search matches will appear here.</p>
        </div>
      ) : (
        <ul className="notifications-list">
          {data.notifications.map((notification) => {
            const detail = notificationDetail(notification);
            return (
              <li
                key={notification.id}
                className={
                  notification.readAt === null
                    ? "notification-item notification-item--unread"
                    : "notification-item"
                }
              >
                <div className="notification-main">
                  <div className="notification-heading">
                    <strong>{notificationLabel(notification.type)}</strong>
                    {notification.readAt === null ? (
                      <span className="source-badge">Unread</span>
                    ) : (
                      <span className="condition-badge">Read</span>
                    )}
                  </div>
                  {detail !== null && <p className="notification-detail">{detail}</p>}
                  <div className="dashboard-meta">
                    <span>{formatDateTime(notification.createdAt)}</span>
                    <span>
                      {notification.channel === "in_app" ? "In-app" : notification.channel}
                    </span>
                    <span>{notification.deliveryState}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busyIds.has(notification.id)}
                  onClick={() => {
                    void handleToggleRead(notification);
                  }}
                >
                  {notification.readAt === null ? "Mark as read" : "Mark as unread"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

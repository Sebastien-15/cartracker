import {
  type EmailDeliverySummary,
  type EmailSender,
  deliverEmailNotifications,
  parseStoredNotificationPreferences,
} from "@cartracker/core";
import type { Repositories } from "@cartracker/db";
import type { WorkerLogger } from "./logger.js";

const RESEND_API_URL = "https://api.resend.com/emails";

export interface ResendEmailSenderOptions {
  apiKey: string;
  from: string;
  fetchImpl?: typeof fetch;
}

/** Minimal Resend HTTP API adapter (no third-party dependency). */
export function createResendEmailSender(options: ResendEmailSenderOptions): EmailSender {
  const apiKey = options.apiKey.trim();
  const from = options.from.trim();
  if (apiKey.length === 0) throw new RangeError("Resend API key must not be empty");
  if (from.length === 0) throw new RangeError("Email sender address must not be empty");
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async send(message) {
      let response: Response;
      try {
        response = await fetchImpl(RESEND_API_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
          }),
        });
      } catch {
        throw new Error("Email provider request failed");
      }
      if (!response.ok) {
        throw new Error(`Email provider rejected request with status ${response.status}`);
      }
    },
  };
}

export interface EmailDeliveryJobOptions {
  repos: Repositories;
  sender: EmailSender | null;
  logger: WorkerLogger;
  now?: () => Date;
  maxAttempts?: number;
}

/**
 * Retry queued email notifications without touching in-app rows. Failed attempts are
 * recorded on the same notification row and retried on later worker cycles.
 */
export async function runEmailDeliveryJob(
  options: EmailDeliveryJobOptions,
): Promise<EmailDeliverySummary> {
  const { repos, logger } = options;
  const now = options.now ?? (() => new Date());
  const preferences = parseStoredNotificationPreferences(repos.settings.get()?.preferences ?? null);
  const pending = repos.notifications
    .list({ channel: "email", deliveryState: "pending" })
    .map((row) => ({
      id: row.id,
      type: row.type,
      channel: row.channel,
      payload: row.payload ?? null,
      deliveryState: row.deliveryState,
      deliveryAttempts: row.deliveryAttempts,
    }));
  const summary = await deliverEmailNotifications({
    candidates: pending,
    preferences,
    sender: options.sender,
    now,
    ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
    markDelivered(notificationId, deliveredAt, attempts) {
      repos.notifications.updateDeliveryState(notificationId, "delivered", {
        deliveredAt,
        deliveryAttempts: attempts,
        lastDeliveryError: null,
        updatedAt: deliveredAt,
      });
    },
    markAttemptFailed(notificationId, failure) {
      repos.notifications.updateDeliveryState(
        notificationId,
        failure.final ? "failed" : "pending",
        {
          deliveryAttempts: failure.attempts,
          lastDeliveryError: failure.error,
          updatedAt: failure.updatedAt,
        },
      );
    },
    markSkipped(notificationId, updatedAt) {
      repos.notifications.updateDeliveryState(notificationId, "skipped", {
        lastDeliveryError: "Email channel is disabled or no email address is configured",
        updatedAt,
      });
    },
    onFailure(info) {
      logger.warn("Email notification delivery failed", {
        notificationId: info.notificationId,
        attempts: info.attempts,
        final: info.final,
        errorMessage: info.error,
      });
    },
  });
  logger.info("Email delivery cycle completed", { ...summary });
  return summary;
}

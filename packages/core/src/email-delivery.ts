import type { NotificationPreferences } from "@cartracker/domain";
import { buildEmailMessage, type EmailSender } from "./notifications.js";
import { sanitizeProviderMessage } from "./sanitize.js";

export const DEFAULT_EMAIL_MAX_ATTEMPTS = 3;
export const EMAIL_NOT_CONFIGURED_ERROR = "Email transport is not configured";

export interface EmailDeliveryCandidate {
  id: number;
  type: string;
  channel: string;
  payload: Record<string, unknown> | null;
  deliveryState: string;
  deliveryAttempts: number;
}

export interface EmailAttemptFailure {
  attempts: number;
  error: string;
  final: boolean;
  updatedAt: string;
}

export interface EmailDeliveryCallbacks {
  markDelivered(notificationId: number, deliveredAt: string, attempts: number): void;
  markAttemptFailed(notificationId: number, failure: EmailAttemptFailure): void;
  markSkipped(notificationId: number, updatedAt: string): void;
}

export interface EmailDeliveryOptions extends EmailDeliveryCallbacks {
  candidates: readonly EmailDeliveryCandidate[];
  preferences: NotificationPreferences;
  sender: EmailSender | null;
  now: () => Date;
  maxAttempts?: number;
  onFailure?: (info: {
    notificationId: number;
    attempts: number;
    error: string;
    final: boolean;
  }) => void;
}

export interface EmailDeliverySummary {
  attempted: number;
  delivered: number;
  retrying: number;
  failed: number;
  skipped: number;
}

/**
 * Deliver queued email notifications one at a time. A delivery failure is recorded
 * on that notification only; in-app notifications are never touched, and the same
 * notification row is retried until `maxAttempts` is exhausted (no duplicate rows).
 */
export async function deliverEmailNotifications(
  options: EmailDeliveryOptions,
): Promise<EmailDeliverySummary> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_EMAIL_MAX_ATTEMPTS;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts must be a positive integer");
  }
  const summary: EmailDeliverySummary = {
    attempted: 0,
    delivered: 0,
    retrying: 0,
    failed: 0,
    skipped: 0,
  };

  for (const candidate of options.candidates) {
    const updatedAt = options.now().toISOString();
    if (candidate.channel !== "email" || candidate.deliveryState !== "pending") {
      continue;
    }
    const message = buildEmailMessage({
      notification: {
        id: candidate.id,
        type: candidate.type,
        payload: candidate.payload,
      },
      preferences: options.preferences,
    });
    if (message === null) {
      options.markSkipped(candidate.id, updatedAt);
      summary.skipped += 1;
      continue;
    }

    summary.attempted += 1;
    const attempts = candidate.deliveryAttempts + 1;
    if (options.sender === null) {
      const failure: EmailAttemptFailure = {
        attempts,
        error: EMAIL_NOT_CONFIGURED_ERROR,
        final: attempts >= maxAttempts,
        updatedAt,
      };
      options.markAttemptFailed(candidate.id, failure);
      if (failure.final) summary.failed += 1;
      else summary.retrying += 1;
      options.onFailure?.({
        notificationId: candidate.id,
        attempts,
        error: failure.error,
        final: failure.final,
      });
      continue;
    }

    try {
      await options.sender.send(message);
      options.markDelivered(candidate.id, options.now().toISOString(), attempts);
      summary.delivered += 1;
    } catch (error: unknown) {
      const rawMessage =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Email delivery failed";
      const failure: EmailAttemptFailure = {
        attempts,
        error: sanitizeProviderMessage(rawMessage),
        final: attempts >= maxAttempts,
        updatedAt: options.now().toISOString(),
      };
      options.markAttemptFailed(candidate.id, failure);
      if (failure.final) summary.failed += 1;
      else summary.retrying += 1;
      options.onFailure?.({
        notificationId: candidate.id,
        attempts,
        error: failure.error,
        final: failure.final,
      });
    }
  }

  return summary;
}

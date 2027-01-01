import {
  type ApiError,
  type ValidationDetail,
  compareTrackedResponseSchema,
  createSavedSearchRequestSchema,
  createTrackedVehicleRequestSchema,
  dashboardResponseSchema,
  listingDetailResponseSchema,
  markAllNotificationsReadResponseSchema,
  notificationListResponseSchema,
  notificationResponseSchema,
  providerIdSchema,
  providerListingIdSchema,
  providersResponseSchema,
  recordRecentlyViewedRequestSchema,
  recordRecentlyViewedResponseSchema,
  recentlyViewedResponseSchema,
  savedSearchCheckResponseSchema,
  savedSearchListResponseSchema,
  savedSearchResponseSchema,
  searchResponseSchema,
  settingsResponseSchema,
  trackedHistoryResponseSchema,
  trackedListResponseSchema,
  trackedVehicleResponseSchema,
  updateNotificationPreferencesRequestSchema,
  updateNotificationRequestSchema,
  updateTrackedVehicleRequestSchema,
} from "@cartracker/domain";
import { type ProviderService, SearchInputError, type SearchCoordinator } from "@cartracker/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { NotificationService } from "./notification-service.js";
import { parseSearchRequestQuery } from "./search-query.js";
import type { TrackingService } from "./tracking-service.js";
import { toValidationDetails } from "./validation.js";

const listingParamsSchema = z.object({
  providerId: providerIdSchema,
  providerListingId: providerListingIdSchema,
});

const trackedIdParamsSchema = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d*$/, "Expected a positive integer id")
    .transform((value) => Number(value))
    .refine((value) => Number.isSafeInteger(value), "Expected a safe integer id"),
});

const RECENTLY_VIEWED_MAX_LIMIT = 50;
const NOTIFICATIONS_MAX_LIMIT = 100;

function parseNotificationListQuery(
  input: unknown,
):
  | { success: true; unreadOnly: boolean; limit: number; offset: number }
  | { success: false; details: ValidationDetail[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { success: false, details: [{ path: "query", message: "Expected query parameters" }] };
  }
  const record = input as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter(
    (key) => key !== "unreadOnly" && key !== "limit" && key !== "offset",
  );
  if (unknownKeys.length > 0) {
    return {
      success: false,
      details: unknownKeys.map((key) => ({
        path: key,
        message: `Unrecognized key: "${key}"`,
      })),
    };
  }
  let unreadOnly = false;
  if (record.unreadOnly !== undefined) {
    if (record.unreadOnly === "true") unreadOnly = true;
    else if (record.unreadOnly === "false") unreadOnly = false;
    else {
      return {
        success: false,
        details: [{ path: "unreadOnly", message: "unreadOnly must be true or false" }],
      };
    }
  }
  let limit = 50;
  if (record.limit !== undefined) {
    if (typeof record.limit !== "string" || !/^\d+$/.test(record.limit.trim())) {
      return {
        success: false,
        details: [
          {
            path: "limit",
            message: `limit must be an integer between 1 and ${NOTIFICATIONS_MAX_LIMIT}`,
          },
        ],
      };
    }
    const parsed = Number(record.limit.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > NOTIFICATIONS_MAX_LIMIT) {
      return {
        success: false,
        details: [
          {
            path: "limit",
            message: `limit must be an integer between 1 and ${NOTIFICATIONS_MAX_LIMIT}`,
          },
        ],
      };
    }
    limit = parsed;
  }
  let offset = 0;
  if (record.offset !== undefined) {
    if (typeof record.offset !== "string" || !/^\d+$/.test(record.offset.trim())) {
      return {
        success: false,
        details: [{ path: "offset", message: "offset must be a non-negative integer" }],
      };
    }
    const parsed = Number(record.offset.trim());
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return {
        success: false,
        details: [{ path: "offset", message: "offset must be a non-negative integer" }],
      };
    }
    offset = parsed;
  }
  return { success: true, unreadOnly, limit, offset };
}

function parseCompareIdsQuery(
  input: unknown,
): { success: true; ids: number[] } | { success: false; details: ValidationDetail[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      success: false,
      details: [{ path: "query", message: "Expected query parameters" }],
    };
  }
  const record = input as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter((key) => key !== "ids");
  if (unknownKeys.length > 0) {
    return {
      success: false,
      details: unknownKeys.map((key) => ({
        path: key,
        message: `Unrecognized key: "${key}"`,
      })),
    };
  }
  const raw = record.ids;
  let rawParts: string[] = [];
  if (typeof raw === "string") {
    rawParts = raw.split(",");
  } else if (Array.isArray(raw) && raw.every((value) => typeof value === "string")) {
    rawParts = raw.flatMap((value) => (value as string).split(","));
  } else {
    return {
      success: false,
      details: [{ path: "ids", message: "ids must be a comma-separated list of tracked IDs" }],
    };
  }
  const trimmedParts = rawParts.map((part) => part.trim());
  if (trimmedParts.some((part) => part.length === 0)) {
    return { success: false, details: [{ path: "ids", message: "ids must not be empty" }] };
  }
  if (trimmedParts.length < 2) {
    return {
      success: false,
      details: [{ path: "ids", message: "At least two tracked vehicle ids are required" }],
    };
  }
  if (trimmedParts.length > 10) {
    return {
      success: false,
      details: [{ path: "ids", message: "At most ten tracked vehicle ids are allowed" }],
    };
  }
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const part of trimmedParts) {
    if (!/^[1-9]\d*$/.test(part)) {
      return {
        success: false,
        details: [{ path: "ids", message: "Each id must be a positive integer" }],
      };
    }
    const value = Number(part);
    if (!Number.isSafeInteger(value)) {
      return {
        success: false,
        details: [{ path: "ids", message: "Each id must be a safe integer" }],
      };
    }
    if (seen.has(value)) {
      return {
        success: false,
        details: [{ path: "ids", message: "Duplicate tracked vehicle ids are not allowed" }],
      };
    }
    seen.add(value);
    ids.push(value);
  }
  return { success: true, ids };
}

function parseRecentlyViewedLimit(
  input: unknown,
): { success: true; limit: number } | { success: false; details: ValidationDetail[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { success: false, details: [{ path: "query", message: "Expected query parameters" }] };
  }
  const record = input as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter((key) => key !== "limit");
  if (unknownKeys.length > 0) {
    return {
      success: false,
      details: unknownKeys.map((key) => ({
        path: key,
        message: `Unrecognized key: "${key}"`,
      })),
    };
  }
  if (record.limit === undefined) return { success: true, limit: 20 };
  const raw = record.limit;
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) {
    return {
      success: false,
      details: [{ path: "limit", message: "limit must be an integer between 1 and 50" }],
    };
  }
  const limit = Number(raw.trim());
  if (!Number.isInteger(limit) || limit < 1 || limit > RECENTLY_VIEWED_MAX_LIMIT) {
    return {
      success: false,
      details: [{ path: "limit", message: "limit must be an integer between 1 and 50" }],
    };
  }
  return { success: true, limit };
}

function validationError(
  reply: FastifyReply,
  message: string,
  details: ValidationDetail[],
): FastifyReply {
  const body: ApiError = { error: "validation_error", message, details };
  return reply.code(400).send(body);
}

function trackedNotFound(reply: FastifyReply): FastifyReply {
  const body: ApiError = {
    error: "tracked_not_found",
    message: "Tracked vehicle not found",
  };
  return reply.code(404).send(body);
}

function notificationNotFound(reply: FastifyReply): FastifyReply {
  return reply.code(404).send({
    error: "notification_not_found",
    message: "Notification not found",
  } satisfies ApiError);
}

function savedSearchNotFound(reply: FastifyReply): FastifyReply {
  return reply.code(404).send({
    error: "saved_search_not_found",
    message: "Saved search not found",
  } satisfies ApiError);
}

export interface RouteDependencies {
  coordinator: SearchCoordinator;
  providerService: ProviderService;
  trackingService: TrackingService;
  notificationService: NotificationService;
}

export function registerRoutes(server: FastifyInstance, dependencies: RouteDependencies): void {
  const { coordinator, providerService, trackingService, notificationService } = dependencies;

  server.get("/api/search", async (request, reply) => {
    const parsed = parseSearchRequestQuery(request.query);
    if (!parsed.success) {
      const body: ApiError = {
        error: "validation_error",
        message: "Invalid search query parameters",
        details: parsed.details,
      };
      return reply.code(400).send(body);
    }
    try {
      const result = await coordinator.search(parsed.query);
      return searchResponseSchema.parse({
        listings: result.listings,
        total: result.total,
        page: result.page,
        limit: result.limit,
        sort: result.sort,
        providerStatuses: result.providerStatuses,
        resolvedLocation: result.resolvedLocation,
      });
    } catch (error: unknown) {
      if (error instanceof SearchInputError) {
        const body: ApiError = {
          error: error.code,
          message: error.message,
        };
        return reply.code(400).send(body);
      }
      throw error;
    }
  });

  server.get("/api/listings/:providerId/:providerListingId", async (request, reply) => {
    const parsedParams = listingParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      const body: ApiError = {
        error: "validation_error",
        message: "Invalid listing path parameters",
        details: toValidationDetails(parsedParams.error.issues, "params"),
      };
      return reply.code(400).send(body);
    }

    const result = await providerService.getListing(
      parsedParams.data.providerId,
      parsedParams.data.providerListingId,
    );

    switch (result.outcome) {
      case "found":
        return listingDetailResponseSchema.parse({ listing: result.listing });
      case "not_found": {
        const body: ApiError = {
          error: "listing_not_found",
          message: "Listing not found",
          providerId: parsedParams.data.providerId,
        };
        return reply.code(404).send(body);
      }
      case "unavailable": {
        const body: ApiError = {
          error: "listing_not_found",
          message: "Listing is unavailable",
          providerId: parsedParams.data.providerId,
        };
        return reply.code(404).send(body);
      }
      case "provider_not_registered": {
        const body: ApiError = {
          error: "provider_not_found",
          message: "Provider is not configured",
          providerId: parsedParams.data.providerId,
        };
        return reply.code(404).send(body);
      }
      case "provider_disabled": {
        const body: ApiError = {
          error: "provider_disabled",
          message: "Provider is disabled",
          providerId: parsedParams.data.providerId,
        };
        return reply.code(404).send(body);
      }
      case "provider_error": {
        const body: ApiError = {
          error: "provider_error",
          message: result.message,
          providerId: result.providerId,
          outcome: result.code,
        };
        return reply.code(502).send(body);
      }
    }
  });

  server.get("/api/providers", async () => {
    const providers = await providerService.listProviders();
    return providersResponseSchema.parse({ providers });
  });

  server.get("/api/tracked", async () => {
    return trackedListResponseSchema.parse(trackingService.listTracked());
  });

  server.post("/api/tracked", async (request, reply) => {
    const parsedBody = createTrackedVehicleRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return validationError(
        reply,
        "Invalid tracked vehicle request",
        toValidationDetails(parsedBody.error.issues, "body"),
      );
    }
    const body = parsedBody.data;
    const lookup = await providerService.getListing(body.providerId, body.providerListingId);
    switch (lookup.outcome) {
      case "found": {
        const result = trackingService.createFromListing(lookup.listing, {
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        });
        return reply
          .code(result.created ? 201 : 200)
          .send(trackedVehicleResponseSchema.parse({ tracked: result.tracked }));
      }
      case "not_found": {
        const error: ApiError = {
          error: "listing_not_found",
          message: "Listing not found",
          providerId: body.providerId,
        };
        return reply.code(404).send(error);
      }
      case "unavailable": {
        const error: ApiError = {
          error: "listing_not_found",
          message: "Listing is unavailable",
          providerId: body.providerId,
        };
        return reply.code(404).send(error);
      }
      case "provider_not_registered": {
        const error: ApiError = {
          error: "provider_not_found",
          message: "Provider is not configured",
          providerId: body.providerId,
        };
        return reply.code(404).send(error);
      }
      case "provider_disabled": {
        const error: ApiError = {
          error: "provider_disabled",
          message: "Provider is disabled",
          providerId: body.providerId,
        };
        return reply.code(404).send(error);
      }
      case "provider_error": {
        const error: ApiError = {
          error: "provider_error",
          message: lookup.message,
          providerId: lookup.providerId,
          outcome: lookup.code,
        };
        return reply.code(502).send(error);
      }
    }
  });

  server.get("/api/tracked/compare", async (request, reply) => {
    const parsed = parseCompareIdsQuery(request.query);
    if (!parsed.success) {
      return validationError(reply, "Invalid compare query parameters", parsed.details);
    }
    const result = trackingService.compare(parsed.ids);
    if ("missingIds" in result) {
      const body: ApiError = {
        error: "tracked_not_found",
        message: "Tracked vehicle not found",
        details: result.missingIds.map((id) => ({
          path: "ids",
          message: `Tracked vehicle ${id} was not found`,
        })),
      };
      return reply.code(404).send(body);
    }
    return compareTrackedResponseSchema.parse(result);
  });

  server.get("/api/tracked/:id", async (request, reply) => {
    const params = trackedIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return validationError(
        reply,
        "Invalid tracked vehicle id",
        toValidationDetails(params.error.issues, "params"),
      );
    }
    const tracked = trackingService.getTracked(params.data.id);
    if (tracked === undefined) return trackedNotFound(reply);
    return trackedVehicleResponseSchema.parse({ tracked });
  });

  server.patch("/api/tracked/:id", async (request, reply) => {
    const params = trackedIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return validationError(
        reply,
        "Invalid tracked vehicle id",
        toValidationDetails(params.error.issues, "params"),
      );
    }
    const parsedBody = updateTrackedVehicleRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return validationError(
        reply,
        "Invalid tracked vehicle update",
        toValidationDetails(parsedBody.error.issues, "body"),
      );
    }
    const updated = trackingService.updateTracked(params.data.id, {
      ...(parsedBody.data.notes !== undefined ? { notes: parsedBody.data.notes } : {}),
      ...(parsedBody.data.status !== undefined ? { status: parsedBody.data.status } : {}),
    });
    if (updated === undefined) return trackedNotFound(reply);
    return trackedVehicleResponseSchema.parse({ tracked: updated });
  });

  server.delete("/api/tracked/:id", async (request, reply) => {
    const params = trackedIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return validationError(
        reply,
        "Invalid tracked vehicle id",
        toValidationDetails(params.error.issues, "params"),
      );
    }
    if (!trackingService.removeTracked(params.data.id)) return trackedNotFound(reply);
    return reply.code(204).send();
  });

  server.get("/api/tracked/:id/history", async (request, reply) => {
    const params = trackedIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return validationError(
        reply,
        "Invalid tracked vehicle id",
        toValidationDetails(params.error.issues, "params"),
      );
    }
    const history = trackingService.getHistory(params.data.id);
    if (history === undefined) return trackedNotFound(reply);
    return trackedHistoryResponseSchema.parse(history);
  });

  server.post("/api/recently-viewed", async (request, reply) => {
    const parsedBody = recordRecentlyViewedRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return validationError(
        reply,
        "Invalid recently viewed request",
        toValidationDetails(parsedBody.error.issues, "body"),
      );
    }
    const viewed = trackingService.recordRecentlyViewed(parsedBody.data.listing);
    return recordRecentlyViewedResponseSchema.parse(viewed);
  });

  server.get("/api/recently-viewed", async (request, reply) => {
    const parsed = parseRecentlyViewedLimit(request.query);
    if (!parsed.success) {
      return validationError(reply, "Invalid recently viewed query parameters", parsed.details);
    }
    return recentlyViewedResponseSchema.parse(trackingService.listRecentlyViewed(parsed.limit));
  });

  server.get("/api/dashboard", async () => {
    return dashboardResponseSchema.parse(trackingService.getDashboard());
  });

  server.get("/api/notifications", async (request, reply) => {
    const parsed = parseNotificationListQuery(request.query);
    if (!parsed.success) {
      return validationError(reply, "Invalid notifications query parameters", parsed.details);
    }
    return notificationListResponseSchema.parse(
      notificationService.listNotifications({
        unreadOnly: parsed.unreadOnly,
        limit: parsed.limit,
        offset: parsed.offset,
      }),
    );
  });

  server.post("/api/notifications/mark-all-read", async () => {
    return markAllNotificationsReadResponseSchema.parse(
      notificationService.markAllNotificationsRead(),
    );
  });

  server.patch("/api/notifications/:id", async (request, reply) => {
    const params = trackedIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return validationError(
        reply,
        "Invalid notification id",
        toValidationDetails(params.error.issues, "params"),
      );
    }
    const parsedBody = updateNotificationRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return validationError(
        reply,
        "Invalid notification update",
        toValidationDetails(parsedBody.error.issues, "body"),
      );
    }
    const notification = notificationService.setNotificationRead(
      params.data.id,
      parsedBody.data.read,
    );
    if (notification === undefined) return notificationNotFound(reply);
    return notificationResponseSchema.parse({ notification });
  });

  server.get("/api/saved-searches", async () => {
    return savedSearchListResponseSchema.parse(notificationService.listSavedSearches());
  });

  server.post("/api/saved-searches", async (request, reply) => {
    const parsedBody = createSavedSearchRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return validationError(
        reply,
        "Invalid saved search request",
        toValidationDetails(parsedBody.error.issues, "body"),
      );
    }
    try {
      const savedSearch = notificationService.createSavedSearch(parsedBody.data);
      return reply.code(201).send(savedSearchResponseSchema.parse({ savedSearch }));
    } catch (error: unknown) {
      if (error instanceof SearchInputError) {
        const body: ApiError = { error: error.code, message: error.message };
        return reply.code(400).send(body);
      }
      throw error;
    }
  });

  server.post("/api/saved-searches/check", async (_request, reply) => {
    try {
      return savedSearchCheckResponseSchema.parse(await notificationService.checkSavedSearches());
    } catch (error: unknown) {
      if (error instanceof SearchInputError) {
        const body: ApiError = { error: error.code, message: error.message };
        return reply.code(400).send(body);
      }
      throw error;
    }
  });

  server.delete("/api/saved-searches/:id", async (request, reply) => {
    const params = trackedIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return validationError(
        reply,
        "Invalid saved search id",
        toValidationDetails(params.error.issues, "params"),
      );
    }
    if (!notificationService.deleteSavedSearch(params.data.id)) return savedSearchNotFound(reply);
    return reply.code(204).send();
  });

  server.get("/api/settings", async () => {
    return settingsResponseSchema.parse({
      preferences: notificationService.getPreferences(),
    });
  });

  server.patch("/api/settings", async (request, reply) => {
    const parsedBody = updateNotificationPreferencesRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return validationError(
        reply,
        "Invalid settings update",
        toValidationDetails(parsedBody.error.issues, "body"),
      );
    }
    const updated = notificationService.updatePreferences(parsedBody.data);
    if (!updated.success) {
      return validationError(
        reply,
        "Invalid notification preferences",
        toValidationDetails(updated.issues, "body"),
      );
    }
    return settingsResponseSchema.parse({ preferences: updated.preferences });
  });
}

import {
  type ApiError,
  listingDetailResponseSchema,
  providerIdSchema,
  providerListingIdSchema,
  providersResponseSchema,
  searchResponseSchema,
} from "@cartracker/domain";
import { type ProviderService, SearchInputError, type SearchCoordinator } from "@cartracker/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseSearchRequestQuery } from "./search-query.js";
import { toValidationDetails } from "./validation.js";

const listingParamsSchema = z.object({
  providerId: providerIdSchema,
  providerListingId: providerListingIdSchema,
});

export interface RouteDependencies {
  coordinator: SearchCoordinator;
  providerService: ProviderService;
}

export function registerRoutes(server: FastifyInstance, dependencies: RouteDependencies): void {
  const { coordinator, providerService } = dependencies;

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
}

import {
  ProviderRegistry,
  type ProviderServiceOptions,
  type SearchCoordinatorOptions,
  type SearchLogger,
  createProviderService,
  createSearchCoordinator,
  sanitizeProviderMessage,
} from "@cartracker/core";
import { DOMAIN_SCHEMA_VERSION, type ProviderAdapter } from "@cartracker/domain";
import { MockProviderAdapter } from "@cartracker/provider-mock";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { registerRoutes } from "./routes.js";

export interface BuildServerOptions {
  logger?: FastifyServerOptions["logger"];
  /** Override the registered provider adapters (tests inject fakes). */
  providers?: readonly ProviderAdapter[];
  /** Explicit enable/disable overrides keyed by provider ID. */
  providerEnabled?: Readonly<Record<string, boolean>>;
  /** Enable/disable the built-in mock provider. Defaults to true. */
  mockProviderEnabled?: boolean;
  providerTimeoutMs?: number;
  maxConcurrency?: number;
  providerPageSize?: number;
  maxProviderPages?: number;
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const server = Fastify({ logger: options.logger ?? true });

  const providers = options.providers ?? [new MockProviderAdapter()];
  const enabledOverrides: Record<string, boolean> = { ...(options.providerEnabled ?? {}) };
  if (options.mockProviderEnabled !== undefined) {
    enabledOverrides.mock = options.mockProviderEnabled;
  }
  const registry = new ProviderRegistry(
    providers,
    Object.keys(enabledOverrides).length > 0 ? { enabled: enabledOverrides } : {},
  );

  const searchLogger: SearchLogger = {
    warn(message, context) {
      server.log.warn(
        {
          component: "search",
          providerId: context.providerId,
          outcome: context.outcome,
          durationMs: context.durationMs,
          listingCount: context.listingCount,
          providerMessage: context.message,
        },
        message,
      );
    },
  };

  const coordinatorOptions: SearchCoordinatorOptions = {
    registry,
    logger: searchLogger,
    ...(options.providerTimeoutMs !== undefined
      ? { providerTimeoutMs: options.providerTimeoutMs }
      : {}),
    ...(options.maxConcurrency !== undefined ? { maxConcurrency: options.maxConcurrency } : {}),
    ...(options.providerPageSize !== undefined
      ? { providerPageSize: options.providerPageSize }
      : {}),
    ...(options.maxProviderPages !== undefined
      ? { maxProviderPages: options.maxProviderPages }
      : {}),
  };
  const providerServiceOptions: ProviderServiceOptions = {
    registry,
    logger: searchLogger,
    ...(options.providerTimeoutMs !== undefined
      ? { providerTimeoutMs: options.providerTimeoutMs }
      : {}),
  };

  const coordinator = createSearchCoordinator(coordinatorOptions);
  const providerService = createProviderService(providerServiceOptions);

  server.get("/health", async () => ({
    status: "ok",
    domainSchemaVersion: DOMAIN_SCHEMA_VERSION,
  }));

  registerRoutes(server, { coordinator, providerService });

  server.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: "not_found", message: "Route not found" });
  });

  server.setErrorHandler((error, request, reply) => {
    const statusCandidate = (error as { statusCode?: unknown }).statusCode;
    const statusCode =
      typeof statusCandidate === "number" && statusCandidate >= 400 && statusCandidate < 500
        ? statusCandidate
        : 500;
    const rawMessage =
      error instanceof Error && error.message.trim().length > 0 ? error.message : "Request failed";
    const safeMessage = sanitizeProviderMessage(rawMessage);
    const errorName = error instanceof Error ? error.name : "Error";
    if (statusCode >= 500) {
      request.log.error(
        { component: "server", errorName, errorMessage: safeMessage },
        "Unhandled request error",
      );
      return reply.code(statusCode).send({
        error: "internal_error",
        message: "Internal server error",
      });
    }
    request.log.warn(
      { component: "server", errorName, errorMessage: safeMessage },
      "Request rejected",
    );
    return reply.code(statusCode).send({
      error: "request_error",
      message: safeMessage,
    });
  });

  return server;
}

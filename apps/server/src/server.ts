import { DOMAIN_SCHEMA_VERSION } from "@cartracker/domain";
import Fastify, { type FastifyInstance } from "fastify";

export interface BuildServerOptions {
  logger?: boolean;
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const server = Fastify({ logger: options.logger ?? true });

  server.get("/health", async () => ({
    status: "ok",
    domainSchemaVersion: DOMAIN_SCHEMA_VERSION,
  }));

  return server;
}

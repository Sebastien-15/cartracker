import { DOMAIN_SCHEMA_VERSION } from "@cartracker/domain";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";

describe("GET /health", () => {
  const servers: ReturnType<typeof buildServer>[] = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  it("reports service and domain schema status", async () => {
    const server = buildServer({ logger: false });
    servers.push(server);

    const response = await server.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "ok",
      domainSchemaVersion: DOMAIN_SCHEMA_VERSION,
    });
  });

  it("returns 404 for unknown routes", async () => {
    const server = buildServer({ logger: false });
    servers.push(server);

    const response = await server.inject({ method: "GET", url: "/does-not-exist" });

    expect(response.statusCode).toBe(404);
  });
});

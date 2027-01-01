import { describe, expect, it } from "vitest";
import {
  ConfigError,
  DEFAULT_DATABASE_PATH,
  DEFAULT_EMAIL_MAX_ATTEMPTS,
  DEFAULT_RETRY_MAX_DELAY_MS,
  DEFAULT_WORKER_INTERVAL_MS,
  loadEmailDeliveryConfig,
  loadWorkerConfig,
  parseWorkerCliArgs,
  resolveDatabasePath,
} from "../src/config.js";

describe("worker config", () => {
  it("loads defaults including the local database path and mock provider", () => {
    const config = loadWorkerConfig({}, { repositoryRoot: "/repo" });
    expect(config).toMatchObject({
      databasePath: "/repo/data/cartracker.db",
      intervalMs: DEFAULT_WORKER_INTERVAL_MS,
      mockProviderEnabled: true,
      providerConcurrency: 2,
      providerTimeoutMs: 5000,
      providerMinIntervalMs: 100,
      retryMaxRetries: 2,
      retryBaseDelayMs: 500,
      retryMaxDelayMs: DEFAULT_RETRY_MAX_DELAY_MS,
    });
    expect(DEFAULT_DATABASE_PATH).toBe("./data/cartracker.db");
  });

  it("parses environment overrides", () => {
    const config = loadWorkerConfig(
      {
        DATABASE_PATH: "/tmp/custom.db",
        WORKER_INTERVAL_MS: "1500",
        MOCK_PROVIDER_ENABLED: "false",
        WORKER_PROVIDER_CONCURRENCY: "4",
        WORKER_PROVIDER_TIMEOUT_MS: "250",
        WORKER_PROVIDER_MIN_INTERVAL_MS: "0",
        WORKER_RETRY_MAX_RETRIES: "0",
        WORKER_RETRY_BASE_DELAY_MS: "0",
        WORKER_RETRY_MAX_DELAY_MS: "0",
      },
      { repositoryRoot: "/repo" },
    );
    expect(config).toEqual({
      databasePath: "/tmp/custom.db",
      intervalMs: 1500,
      mockProviderEnabled: false,
      providerConcurrency: 4,
      providerTimeoutMs: 250,
      providerMinIntervalMs: 0,
      retryMaxRetries: 0,
      retryBaseDelayMs: 0,
      retryMaxDelayMs: 0,
    });
  });

  it("rejects invalid environment values and empty database paths", () => {
    expect(() => loadWorkerConfig({ WORKER_INTERVAL_MS: "0" })).toThrow(ConfigError);
    expect(() => loadWorkerConfig({ WORKER_INTERVAL_MS: "1.5" })).toThrow(ConfigError);
    expect(() => loadWorkerConfig({ MOCK_PROVIDER_ENABLED: "yes" })).toThrow(ConfigError);
    expect(() => loadWorkerConfig({ WORKER_PROVIDER_CONCURRENCY: "33" })).toThrow(ConfigError);
    expect(() => loadWorkerConfig({ WORKER_PROVIDER_TIMEOUT_MS: "-1" })).toThrow(ConfigError);
    expect(() => loadWorkerConfig({ WORKER_RETRY_MAX_RETRIES: "11" })).toThrow(ConfigError);
    expect(() => loadWorkerConfig({ DATABASE_PATH: "   " })).toThrow(ConfigError);
  });

  it("keeps special database paths and resolves relative ones from the repository root", () => {
    expect(resolveDatabasePath(":memory:", "/repo")).toBe(":memory:");
    expect(resolveDatabasePath("file:test.db", "/repo")).toBe("file:test.db");
    expect(resolveDatabasePath("./data/cartracker.db", "/repo")).toBe("/repo/data/cartracker.db");
  });

  it("loads optional email delivery configuration only when complete", () => {
    expect(loadEmailDeliveryConfig({})).toEqual({
      resendApiKey: null,
      emailFrom: null,
      maxAttempts: DEFAULT_EMAIL_MAX_ATTEMPTS,
    });
    expect(
      loadEmailDeliveryConfig({
        RESEND_API_KEY: "re_test",
        EMAIL_FROM: "alerts@example.invalid",
        WORKER_EMAIL_MAX_ATTEMPTS: "5",
      }),
    ).toEqual({
      resendApiKey: "re_test",
      emailFrom: "alerts@example.invalid",
      maxAttempts: 5,
    });
    expect(() => loadEmailDeliveryConfig({ RESEND_API_KEY: "re_test" })).toThrow(ConfigError);
    expect(() => loadEmailDeliveryConfig({ EMAIL_FROM: "alerts@example.invalid" })).toThrow(
      ConfigError,
    );
    expect(() =>
      loadEmailDeliveryConfig({
        RESEND_API_KEY: "re_test",
        EMAIL_FROM: "alerts@example.invalid",
        WORKER_EMAIL_MAX_ATTEMPTS: "0",
      }),
    ).toThrow(ConfigError);
  });

  it("parses CLI arguments and rejects unknown ones", () => {
    expect(parseWorkerCliArgs([])).toEqual({ once: false, help: false });
    expect(parseWorkerCliArgs(["--once"])).toEqual({ once: true, help: false });
    expect(parseWorkerCliArgs(["--help"])).toEqual({ once: false, help: true });
    expect(() => parseWorkerCliArgs(["--wat"])).toThrow(ConfigError);
  });
});

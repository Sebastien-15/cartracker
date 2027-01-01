import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_DATABASE_PATH = "./data/cartracker.db";
export const DEFAULT_WORKER_INTERVAL_MS = 300_000;
export const DEFAULT_PROVIDER_CONCURRENCY = 2;
export const DEFAULT_PROVIDER_TIMEOUT_MS = 5000;
export const DEFAULT_PROVIDER_MIN_INTERVAL_MS = 100;
export const DEFAULT_RETRY_MAX_RETRIES = 2;
export const DEFAULT_RETRY_BASE_DELAY_MS = 500;
export const DEFAULT_RETRY_MAX_DELAY_MS = 30_000;
export const DEFAULT_EMAIL_MAX_ATTEMPTS = 3;

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface WorkerConfig {
  databasePath: string;
  intervalMs: number;
  mockProviderEnabled: boolean;
  providerConcurrency: number;
  providerTimeoutMs: number;
  providerMinIntervalMs: number;
  retryMaxRetries: number;
  retryBaseDelayMs: number;
  retryMaxDelayMs: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function parseInteger(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ConfigError(`${name} must be an integer between ${min} and ${max}`);
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseBoolean(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new ConfigError(`${name} must be true or false`);
}

export function resolveDatabasePath(
  configuredPath: string,
  repositoryRoot: string = REPOSITORY_ROOT,
): string {
  if (configuredPath === ":memory:" || configuredPath.startsWith("file:")) return configuredPath;
  return resolve(repositoryRoot, configuredPath);
}

/** Load and validate worker configuration from environment variables. */
export function loadWorkerConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: { repositoryRoot?: string } = {},
): WorkerConfig {
  const configuredPath = env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH;
  if (configuredPath.trim() === "") {
    throw new ConfigError("DATABASE_PATH must not be empty");
  }
  return {
    databasePath: resolveDatabasePath(
      configuredPath.trim(),
      options.repositoryRoot ?? REPOSITORY_ROOT,
    ),
    intervalMs: parseInteger(
      "WORKER_INTERVAL_MS",
      env.WORKER_INTERVAL_MS,
      DEFAULT_WORKER_INTERVAL_MS,
      1,
      86_400_000,
    ),
    mockProviderEnabled: parseBoolean("MOCK_PROVIDER_ENABLED", env.MOCK_PROVIDER_ENABLED, true),
    providerConcurrency: parseInteger(
      "WORKER_PROVIDER_CONCURRENCY",
      env.WORKER_PROVIDER_CONCURRENCY,
      DEFAULT_PROVIDER_CONCURRENCY,
      1,
      32,
    ),
    providerTimeoutMs: parseInteger(
      "WORKER_PROVIDER_TIMEOUT_MS",
      env.WORKER_PROVIDER_TIMEOUT_MS,
      DEFAULT_PROVIDER_TIMEOUT_MS,
      1,
      600_000,
    ),
    providerMinIntervalMs: parseInteger(
      "WORKER_PROVIDER_MIN_INTERVAL_MS",
      env.WORKER_PROVIDER_MIN_INTERVAL_MS,
      DEFAULT_PROVIDER_MIN_INTERVAL_MS,
      0,
      600_000,
    ),
    retryMaxRetries: parseInteger(
      "WORKER_RETRY_MAX_RETRIES",
      env.WORKER_RETRY_MAX_RETRIES,
      DEFAULT_RETRY_MAX_RETRIES,
      0,
      10,
    ),
    retryBaseDelayMs: parseInteger(
      "WORKER_RETRY_BASE_DELAY_MS",
      env.WORKER_RETRY_BASE_DELAY_MS,
      DEFAULT_RETRY_BASE_DELAY_MS,
      0,
      600_000,
    ),
    retryMaxDelayMs: parseInteger(
      "WORKER_RETRY_MAX_DELAY_MS",
      env.WORKER_RETRY_MAX_DELAY_MS,
      DEFAULT_RETRY_MAX_DELAY_MS,
      0,
      3_600_000,
    ),
  };
}

export interface EmailDeliveryConfig {
  resendApiKey: string | null;
  emailFrom: string | null;
  maxAttempts: number;
}

/**
 * Optional email delivery configuration. Email delivery stays disabled unless both
 * `RESEND_API_KEY` and `EMAIL_FROM` are provided.
 */
export function loadEmailDeliveryConfig(env: NodeJS.ProcessEnv = process.env): EmailDeliveryConfig {
  const apiKey = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.EMAIL_FROM ?? "").trim();
  if ((apiKey.length === 0) !== (from.length === 0)) {
    throw new ConfigError("RESEND_API_KEY and EMAIL_FROM must be set together");
  }
  return {
    resendApiKey: apiKey.length > 0 ? apiKey : null,
    emailFrom: from.length > 0 ? from : null,
    maxAttempts: parseInteger(
      "WORKER_EMAIL_MAX_ATTEMPTS",
      env.WORKER_EMAIL_MAX_ATTEMPTS,
      DEFAULT_EMAIL_MAX_ATTEMPTS,
      1,
      10,
    ),
  };
}

export interface WorkerCliArgs {
  once: boolean;
  help: boolean;
}

export function parseWorkerCliArgs(argv: readonly string[]): WorkerCliArgs {
  let once = false;
  let help = false;
  for (const arg of argv) {
    if (arg === "--once") {
      once = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else {
      throw new ConfigError(`Unknown worker argument: ${arg}`);
    }
  }
  return { once, help };
}

export const WORKER_USAGE = `Usage: cartracker-worker [options]

Refreshes tracked listings once or on a configurable interval.

Options:
  --once    Run one refresh pass and exit
  --help    Show this help

Environment:
  DATABASE_PATH                    SQLite database path (default: ${DEFAULT_DATABASE_PATH})
  WORKER_INTERVAL_MS               Delay between refresh runs (default: ${DEFAULT_WORKER_INTERVAL_MS})
  MOCK_PROVIDER_ENABLED            Register the synthetic mock provider (default: true)
  WORKER_PROVIDER_CONCURRENCY      Max providers refreshed in parallel (default: ${DEFAULT_PROVIDER_CONCURRENCY})
  WORKER_PROVIDER_TIMEOUT_MS       Timeout per provider request (default: ${DEFAULT_PROVIDER_TIMEOUT_MS})
  WORKER_PROVIDER_MIN_INTERVAL_MS  Minimum spacing between requests to one provider (default: ${DEFAULT_PROVIDER_MIN_INTERVAL_MS})
  WORKER_RETRY_MAX_RETRIES         Retries for transient failures (default: ${DEFAULT_RETRY_MAX_RETRIES})
  WORKER_RETRY_BASE_DELAY_MS       Base retry backoff delay (default: ${DEFAULT_RETRY_BASE_DELAY_MS})
  WORKER_RETRY_MAX_DELAY_MS        Maximum retry delay before giving up (default: ${DEFAULT_RETRY_MAX_DELAY_MS})
  RESEND_API_KEY                   Optional Resend API key for email notifications
  EMAIL_FROM                       Optional sender address for email notifications
  WORKER_EMAIL_MAX_ATTEMPTS        Delivery attempts before marking email failed (default: ${DEFAULT_EMAIL_MAX_ATTEMPTS})
`;

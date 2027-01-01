import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 3000;
export const DEFAULT_DATABASE_PATH = "./data/cartracker.db";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface ServerConfig {
  host: string;
  port: number;
  /** The mock provider is enabled by default; no external provider is enabled implicitly. */
  mockProviderEnabled: boolean;
  databasePath: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PORT;
  if (!/^\d+$/.test(raw.trim())) {
    throw new ConfigError("PORT must be an integer between 1 and 65535");
  }
  const port = Number(raw.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError("PORT must be an integer between 1 and 65535");
  }
  return port;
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

/** Load and validate server configuration from environment variables. */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: { repositoryRoot?: string } = {},
): ServerConfig {
  const host = env.HOST === undefined ? DEFAULT_HOST : env.HOST.trim();
  if (host.length === 0) {
    throw new ConfigError("HOST must not be empty");
  }
  const configuredDatabasePath = env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH;
  if (configuredDatabasePath.trim() === "") {
    throw new ConfigError("DATABASE_PATH must not be empty");
  }
  return {
    host,
    port: parsePort(env.PORT),
    mockProviderEnabled: parseBoolean("MOCK_PROVIDER_ENABLED", env.MOCK_PROVIDER_ENABLED, true),
    databasePath: resolveDatabasePath(
      configuredDatabasePath.trim(),
      options.repositoryRoot ?? REPOSITORY_ROOT,
    ),
  };
}

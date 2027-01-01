import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ConfigError,
  DEFAULT_DATABASE_PATH,
  DEFAULT_HOST,
  DEFAULT_PORT,
  loadConfig,
} from "../src/config.js";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

describe("loadConfig", () => {
  it("defaults to localhost, port 3000, the mock provider, and the default database", () => {
    expect(loadConfig({})).toEqual({
      host: DEFAULT_HOST,
      port: DEFAULT_PORT,
      mockProviderEnabled: true,
      databasePath: resolve(REPOSITORY_ROOT, DEFAULT_DATABASE_PATH),
    });
    expect(DEFAULT_HOST).toBe("127.0.0.1");
  });

  it("reads validated HOST, PORT, MOCK_PROVIDER_ENABLED, and DATABASE_PATH overrides", () => {
    expect(
      loadConfig({
        HOST: " 127.0.0.1 ",
        PORT: "4100",
        MOCK_PROVIDER_ENABLED: "false",
        DATABASE_PATH: " ./data/test.db ",
      }),
    ).toEqual({
      host: "127.0.0.1",
      port: 4100,
      mockProviderEnabled: false,
      databasePath: resolve(REPOSITORY_ROOT, "data/test.db"),
    });
    expect(loadConfig({ MOCK_PROVIDER_ENABLED: "0" }).mockProviderEnabled).toBe(false);
    expect(loadConfig({ MOCK_PROVIDER_ENABLED: "TRUE" }).mockProviderEnabled).toBe(true);
    expect(loadConfig({ DATABASE_PATH: ":memory:" }).databasePath).toBe(":memory:");
    expect(loadConfig({ DATABASE_PATH: "file:local.db" }).databasePath).toBe("file:local.db");
    expect(
      loadConfig({ DATABASE_PATH: "data/custom.db" }, { repositoryRoot: "/tmp/app" }).databasePath,
    ).toBe("/tmp/app/data/custom.db");
  });

  it("rejects an empty DATABASE_PATH", () => {
    expect(() => loadConfig({ DATABASE_PATH: "   " })).toThrow(ConfigError);
  });

  it.each(["", "abc", "0", "65536", "3000.5", "-1"])("rejects invalid PORT %j", (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(ConfigError);
  });

  it("rejects empty HOST and invalid boolean values", () => {
    expect(() => loadConfig({ HOST: "   " })).toThrow(ConfigError);
    expect(() => loadConfig({ MOCK_PROVIDER_ENABLED: "maybe" })).toThrow(ConfigError);
  });
});

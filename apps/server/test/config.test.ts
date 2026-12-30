import { describe, expect, it } from "vitest";
import { ConfigError, DEFAULT_HOST, DEFAULT_PORT, loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("defaults to localhost, port 3000, and the mock provider enabled", () => {
    expect(loadConfig({})).toEqual({
      host: DEFAULT_HOST,
      port: DEFAULT_PORT,
      mockProviderEnabled: true,
    });
    expect(DEFAULT_HOST).toBe("127.0.0.1");
  });

  it("reads validated HOST, PORT, and MOCK_PROVIDER_ENABLED overrides", () => {
    expect(
      loadConfig({
        HOST: " 127.0.0.1 ",
        PORT: "4100",
        MOCK_PROVIDER_ENABLED: "false",
      }),
    ).toEqual({
      host: "127.0.0.1",
      port: 4100,
      mockProviderEnabled: false,
    });
    expect(loadConfig({ MOCK_PROVIDER_ENABLED: "0" }).mockProviderEnabled).toBe(false);
    expect(loadConfig({ MOCK_PROVIDER_ENABLED: "TRUE" }).mockProviderEnabled).toBe(true);
  });

  it.each(["", "abc", "0", "65536", "3000.5", "-1"])("rejects invalid PORT %j", (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(ConfigError);
  });

  it("rejects empty HOST and invalid boolean values", () => {
    expect(() => loadConfig({ HOST: "   " })).toThrow(ConfigError);
    expect(() => loadConfig({ MOCK_PROVIDER_ENABLED: "maybe" })).toThrow(ConfigError);
  });
});

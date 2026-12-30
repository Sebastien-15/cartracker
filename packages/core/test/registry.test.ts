import { describe, expect, it } from "vitest";
import { ProviderRegistry } from "../src/index.js";
import { FakeAdapter } from "./helpers.js";

describe("ProviderRegistry", () => {
  it("enables registered providers by default and preserves registration order", () => {
    const first = new FakeAdapter("first");
    const second = new FakeAdapter("second");
    const registry = new ProviderRegistry([first, second]);
    expect(registry.listEnabled()).toEqual([first, second]);
    expect(registry.listAll()).toHaveLength(2);
    expect(registry.isEnabled("first")).toBe(true);
    expect(registry.get("second")?.adapter).toBe(second);
  });

  it("excludes disabled providers from listEnabled and reports disabled state", () => {
    const enabled = new FakeAdapter("enabled");
    const disabled = new FakeAdapter("disabled");
    const registry = new ProviderRegistry([enabled, disabled], {
      enabled: { disabled: false },
    });
    expect(registry.listEnabled()).toEqual([enabled]);
    expect(registry.isEnabled("enabled")).toBe(true);
    expect(registry.isEnabled("disabled")).toBe(false);
    expect(registry.listAll().map((entry) => entry.adapter)).toEqual([enabled, disabled]);
  });

  it("supports defaultEnabled false with explicit enablement", () => {
    const one = new FakeAdapter("one");
    const two = new FakeAdapter("two");
    const registry = new ProviderRegistry([one, two], {
      defaultEnabled: false,
      enabled: { two: true },
    });
    expect(registry.listEnabled()).toEqual([two]);
    expect(registry.isEnabled("one")).toBe(false);
  });

  it("rejects duplicate provider IDs, unknown config IDs, and invalid IDs", () => {
    expect(() => new ProviderRegistry([new FakeAdapter("dup"), new FakeAdapter("dup")])).toThrow(
      /Duplicate provider/,
    );
    expect(
      () => new ProviderRegistry([new FakeAdapter("known")], { enabled: { unknown: false } }),
    ).toThrow(/unknown provider/);
    expect(() => new ProviderRegistry([new FakeAdapter("Not_Kebab")])).toThrow();
  });
});

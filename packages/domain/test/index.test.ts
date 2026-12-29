import { describe, expect, it } from "vitest";
import { DOMAIN_SCHEMA_VERSION, providerIdSchema } from "../src/index.js";

describe("domain schema", () => {
  it("exposes a positive schema version", () => {
    expect(DOMAIN_SCHEMA_VERSION).toBeGreaterThan(0);
  });

  it("accepts lowercase kebab-case provider IDs", () => {
    expect(providerIdSchema.parse("mock")).toBe("mock");
    expect(providerIdSchema.parse("dealer-feed-1")).toBe("dealer-feed-1");
  });

  it.each(["", "Mock", "has space", "-leading", "has_underscore"])(
    "rejects invalid provider ID %j",
    (value) => {
      expect(providerIdSchema.safeParse(value).success).toBe(false);
    },
  );
});

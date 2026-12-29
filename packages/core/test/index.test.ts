import { DOMAIN_SCHEMA_VERSION } from "@cartracker/domain";
import { describe, expect, it } from "vitest";
import { CORE_PACKAGE_NAME } from "../src/index.js";

describe("core package bootstrap", () => {
  it("can import the domain package", () => {
    expect(CORE_PACKAGE_NAME).toBe("@cartracker/core");
    expect(DOMAIN_SCHEMA_VERSION).toBeGreaterThan(0);
  });
});

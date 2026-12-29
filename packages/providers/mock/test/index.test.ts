import { describe, expect, it } from "vitest";
import { MOCK_PROVIDER_ID } from "../src/index.js";

describe("mock provider bootstrap", () => {
  it("exposes a valid provider ID", () => {
    expect(MOCK_PROVIDER_ID).toBe("mock");
  });
});

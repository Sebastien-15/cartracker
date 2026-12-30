import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ensureProvider, makeListing, seedTrackedListing, withTempDatabase } from "./helpers.js";

const execFileAsync = promisify(execFile);
const workerEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

function parseLogLines(stdout: string): Array<Record<string, unknown>> {
  return stdout
    .split("\n")
    .filter((line) => line.trim().startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("worker CLI process", () => {
  it("runs one refresh pass against the database in a separate process", async () => {
    await withTempDatabase(async ({ repos, filename }) => {
      ensureProvider(repos, "mock", "Mock Provider");
      const listing = makeListing("mock", "mock-001");
      const seeded = seedTrackedListing(repos, listing);
      const { stdout, stderr } = await execFileAsync(process.execPath, [workerEntry, "--once"], {
        env: {
          ...process.env,
          DATABASE_PATH: filename,
          WORKER_PROVIDER_MIN_INTERVAL_MS: "0",
          WORKER_RETRY_MAX_RETRIES: "0",
        },
        timeout: 15_000,
      });
      expect(stderr).toBe("");
      const logs = parseLogLines(stdout);
      expect(logs.some((log) => log.message === "Worker refresh run completed")).toBe(true);
      expect(logs.some((log) => log.checked === 1)).toBe(true);
      expect(repos.listings.getById(seeded.listingId)?.lastCheckedAt).not.toBeNull();
      expect(repos.listings.getById(seeded.listingId)?.lastCheckOutcome).not.toBeNull();
    });
  }, 20_000);

  it("prints usage for --help without opening the database", async () => {
    const { stdout, stderr } = await execFileAsync(process.execPath, [workerEntry, "--help"], {
      env: { ...process.env, DATABASE_PATH: "/nonexistent/path/db.sqlite" },
      timeout: 15_000,
    });
    expect(stderr).toBe("");
    expect(stdout).toContain("Usage: cartracker-worker");
  }, 20_000);
});

import type { ValidationDetail } from "@cartracker/domain";

export interface ValidationIssueLike {
  path: readonly PropertyKey[];
  message: string;
}

/** Normalize Zod issues into the public API validation detail shape. */
export function toValidationDetails(
  issues: readonly ValidationIssueLike[],
  rootPath = "query",
): ValidationDetail[] {
  return issues.map((issue) => ({
    path: issue.path.length === 0 ? rootPath : issue.path.map(String).join("."),
    message: issue.message,
  }));
}

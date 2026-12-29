/** Current time as an ISO-8601 UTC string (matches SQLite timestamp defaults). */
export function nowIso(): string {
  return new Date().toISOString();
}

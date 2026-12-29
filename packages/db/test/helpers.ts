import {
  createRepositories,
  type DatabaseConnection,
  openDatabase,
  type ProviderRow,
  type Repositories,
} from "../src/index.js";

export interface TestDatabase {
  connection: DatabaseConnection;
  repos: Repositories;
}

export function withTestDatabase<T>(run: (context: TestDatabase) => T): T {
  const connection = openDatabase(":memory:");
  try {
    return run({ connection, repos: createRepositories(connection.db) });
  } finally {
    connection.close();
  }
}

export function ensureProvider(repos: Repositories, id = "mock"): ProviderRow {
  const existing = repos.providers.getById(id);
  if (existing) {
    return existing;
  }
  return repos.providers.upsert({ id, displayName: `${id} provider` });
}

export function sqliteErrorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

export function listTableNames(connection: DatabaseConnection): string[] {
  const rows = connection.sqlite
    .prepare(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
    )
    .all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

export const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

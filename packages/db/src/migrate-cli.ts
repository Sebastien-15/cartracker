import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./database.js";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const configuredPath = process.env.DATABASE_PATH ?? "./data/cartracker.db";
const databasePath = resolve(repositoryRoot, configuredPath);

const connection = openDatabase(databasePath);
try {
  process.stdout.write(`Database migrated: ${databasePath}\n`);
} finally {
  connection.close();
}

import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig(process.env);
} catch (error: unknown) {
  const message = error instanceof Error ? error.message : "Invalid server configuration";
  process.stderr.write(`Invalid configuration: ${message}\n`);
  process.exit(1);
}

const server = buildServer({
  mockProviderEnabled: config.mockProviderEnabled,
  databasePath: config.databasePath,
});

try {
  await server.listen({ host: config.host, port: config.port });
} catch (error) {
  server.log.error(error);
  process.exit(1);
}

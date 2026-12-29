import { buildServer } from "./server.js";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  process.stderr.write(`Invalid PORT value: ${process.env.PORT ?? ""}\n`);
  process.exit(1);
}

const server = buildServer();

try {
  await server.listen({ host, port });
} catch (error) {
  server.log.error(error);
  process.exit(1);
}

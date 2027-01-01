import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createResendEmailSender, runEmailDeliveryJob } from "./email-delivery.js";
import { runRefreshJob } from "./refresh.js";
import { runSavedSearchJob } from "./saved-searches.js";
import { createRepositories, openDatabase } from "@cartracker/db";
import { MockProviderAdapter } from "@cartracker/provider-mock";
import type { ProviderAdapter } from "@cartracker/domain";
import {
  ConfigError,
  WORKER_USAGE,
  loadEmailDeliveryConfig,
  loadWorkerConfig,
  parseWorkerCliArgs,
  type EmailDeliveryConfig,
  type WorkerConfig,
} from "./config.js";
import { defaultWorkerLogger } from "./logger.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

async function main(): Promise<void> {
  let cli: ReturnType<typeof parseWorkerCliArgs>;
  try {
    cli = parseWorkerCliArgs(process.argv.slice(2));
  } catch (error: unknown) {
    process.stderr.write(`Invalid worker arguments: ${errorMessage(error)}\n`);
    process.stderr.write(WORKER_USAGE);
    process.exitCode = 2;
    return;
  }
  if (cli.help) {
    process.stdout.write(WORKER_USAGE);
    return;
  }

  let config: WorkerConfig;
  let emailConfig: EmailDeliveryConfig;
  try {
    config = loadWorkerConfig(process.env);
    emailConfig = loadEmailDeliveryConfig(process.env);
  } catch (error: unknown) {
    process.stderr.write(`Invalid worker configuration: ${errorMessage(error)}\n`);
    process.exitCode = 1;
    return;
  }

  const connection = openDatabase(config.databasePath);
  const repos = createRepositories(connection.db);
  const adapters: ProviderAdapter[] = config.mockProviderEnabled ? [new MockProviderAdapter()] : [];
  const emailSender =
    emailConfig.resendApiKey !== null && emailConfig.emailFrom !== null
      ? createResendEmailSender({
          apiKey: emailConfig.resendApiKey,
          from: emailConfig.emailFrom,
        })
      : null;
  const runOnce = async (): Promise<void> => {
    await runRefreshJob({
      repos,
      adapters,
      logger: defaultWorkerLogger,
      providerTimeoutMs: config.providerTimeoutMs,
      providerConcurrency: config.providerConcurrency,
      minProviderIntervalMs: config.providerMinIntervalMs,
      maxRetries: config.retryMaxRetries,
      retryBaseDelayMs: config.retryBaseDelayMs,
      retryMaxDelayMs: config.retryMaxDelayMs,
    });
    try {
      await runSavedSearchJob({
        repos,
        adapters,
        logger: defaultWorkerLogger,
        providerTimeoutMs: config.providerTimeoutMs,
        maxConcurrency: config.providerConcurrency,
      });
    } catch (error: unknown) {
      defaultWorkerLogger.warn("Saved search check failed", {
        errorName: error instanceof Error ? error.name : "Error",
        errorMessage: errorMessage(error),
      });
    }
    try {
      await runEmailDeliveryJob({
        repos,
        sender: emailSender,
        logger: defaultWorkerLogger,
        maxAttempts: emailConfig.maxAttempts,
      });
    } catch (error: unknown) {
      defaultWorkerLogger.warn("Email delivery cycle failed", {
        errorName: error instanceof Error ? error.name : "Error",
        errorMessage: errorMessage(error),
      });
    }
  };

  try {
    if (cli.once) {
      await runOnce();
      return;
    }

    let stopping = false;
    let timer: NodeJS.Timeout | null = null;
    let wake: (() => void) | null = null;
    const stop = (): void => {
      stopping = true;
      if (timer !== null) clearTimeout(timer);
      wake?.();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);

    while (!stopping) {
      try {
        await runOnce();
      } catch (error: unknown) {
        defaultWorkerLogger.warn("Worker refresh run crashed", {
          errorName: error instanceof Error ? error.name : "Error",
          errorMessage: errorMessage(error),
        });
        if (cli.once) throw error;
      }
      if (stopping) break;
      await new Promise<void>((resolve) => {
        wake = resolve;
        timer = setTimeout(() => {
          timer = null;
          wake = null;
          resolve();
        }, config.intervalMs);
      });
    }
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  } catch (error: unknown) {
    process.stderr.write(`Worker failed: ${errorMessage(error)}\n`);
    process.exitCode = 1;
  } finally {
    connection.close();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await main();
}

export { ConfigError };

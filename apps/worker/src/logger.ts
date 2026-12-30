export interface WorkerLogContext {
  [key: string]: unknown;
}

export interface WorkerLogger {
  info(message: string, context?: WorkerLogContext): void;
  warn(message: string, context?: WorkerLogContext): void;
}

function writeLog(level: "info" | "warn", message: string, context: WorkerLogContext = {}): void {
  const line = `${JSON.stringify({
    level,
    component: "worker",
    timestamp: new Date().toISOString(),
    message,
    ...context,
  })}\n`;
  if (level === "warn") {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }
}

export const defaultWorkerLogger: WorkerLogger = {
  info(message, context) {
    writeLog("info", message, context);
  },
  warn(message, context) {
    writeLog("warn", message, context);
  },
};

import { ProviderError, type ProviderId } from "@cartracker/domain";

/**
 * Wrap a provider call with a timeout that rejects with a typed `timeout`
 * `ProviderError`. Late completions after the timeout are ignored.
 */
export function withProviderTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  providerId: ProviderId,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new ProviderError("timeout", `Provider "${providerId}" timed out after ${timeoutMs} ms`, {
          providerId,
        }),
      );
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

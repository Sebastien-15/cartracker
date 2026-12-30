import { type ProviderAdapter, type ProviderId, providerIdSchema } from "@cartracker/domain";

export interface RegisteredProvider {
  readonly adapter: ProviderAdapter;
  readonly enabled: boolean;
}

export interface ProviderRegistryOptions {
  /** Explicit per-provider enable/disable overrides. */
  enabled?: Readonly<Record<string, boolean>>;
  /** Whether registered providers are enabled when not listed in `enabled`. Defaults to true. */
  defaultEnabled?: boolean;
}

/**
 * Configuration seam between provider packages and core. Core knows only the
 * adapter interface and provider IDs; the server/worker compose concrete adapters.
 * Disabled providers are never returned by `listEnabled` and are never invoked.
 */
export class ProviderRegistry {
  private readonly entries = new Map<ProviderId, RegisteredProvider>();

  constructor(adapters: readonly ProviderAdapter[] = [], options: ProviderRegistryOptions = {}) {
    const defaultEnabled = options.defaultEnabled ?? true;
    for (const adapter of adapters) {
      const providerId = providerIdSchema.parse(adapter.providerId);
      if (this.entries.has(providerId)) {
        throw new Error(`Duplicate provider registration for "${providerId}"`);
      }
      const override = options.enabled?.[providerId];
      this.entries.set(providerId, {
        adapter,
        enabled: override ?? defaultEnabled,
      });
    }
    if (options.enabled !== undefined) {
      for (const key of Object.keys(options.enabled)) {
        const providerId = providerIdSchema.parse(key);
        if (!this.entries.has(providerId)) {
          throw new Error(`Provider configuration references unknown provider "${providerId}"`);
        }
      }
    }
  }

  listAll(): RegisteredProvider[] {
    return [...this.entries.values()];
  }

  listEnabled(): ProviderAdapter[] {
    return this.listAll()
      .filter((entry) => entry.enabled)
      .map((entry) => entry.adapter);
  }

  get(providerId: ProviderId): RegisteredProvider | undefined {
    return this.entries.get(providerId);
  }

  isEnabled(providerId: ProviderId): boolean {
    return this.entries.get(providerId)?.enabled ?? false;
  }
}

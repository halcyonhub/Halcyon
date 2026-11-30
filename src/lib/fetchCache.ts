interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const valueCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Shared TTL + in-flight deduplication cache for frontend IPC and network reads.
 * Concurrent callers for the same `key` share one promise, and resolved values
 * stay cached for `ttlMs`. Rejections are evicted immediately so retries recover.
 */
export function cachedFetch<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  force = false
): Promise<T> {
  const now = Date.now();
  if (!force) {
    const cached = valueCache.get(key);
    if (cached && cached.expiresAt > now) {
      return Promise.resolve(cached.value as T);
    }
    const pending = inFlight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }
  } else {
    valueCache.delete(key);
  }

  const promise = fetcher()
    .then((value) => {
      if (ttlMs > 0) {
        valueCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      }
      return value;
    })
    .finally(() => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, promise);
  return promise;
}

/**
 * Invalidates a cached entry by exact key (or prefix), or clears the whole cache
 * when called with no key.
 */
export function invalidateCache(key?: string, prefix = false): void {
  if (!key) {
    valueCache.clear();
    return;
  }
  if (!prefix) {
    valueCache.delete(key);
    return;
  }
  for (const k of valueCache.keys()) {
    if (k.startsWith(key)) {
      valueCache.delete(k);
    }
  }
}

/**
 * Updates a cache entry in-place after a local mutation so sibling views stay fresh.
 */
export function primeCache<T>(key: string, value: T, ttlMs: number): void {
  if (ttlMs <= 0) return;
  valueCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

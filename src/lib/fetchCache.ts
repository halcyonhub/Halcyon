interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const valueCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();
const epochs = new Map<string, number>();
let globalEpoch = 0;

function getKeyEpoch(key: string): number {
  return epochs.get(key) ?? 0;
}

function bumpKeyEpoch(key: string): number {
  const next = getKeyEpoch(key) + 1;
  epochs.set(key, next);
  return next;
}

/**
 * Shared TTL + in-flight deduplication cache for frontend IPC and network reads.
 * Concurrent callers for the same `key` share one promise, and resolved values
 * stay cached for `ttlMs`. Rejections are evicted immediately so retries recover.
 * Epoch tracking ensures invalidated, forced, or primed keys can never be
 * overwritten by stale in-flight fetches.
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
    bumpKeyEpoch(key);
    valueCache.delete(key);
    inFlight.delete(key);
  }

  const startEpoch = getKeyEpoch(key);
  const startGlobal = globalEpoch;

  const promise = fetcher()
    .then((value) => {
      if (
        ttlMs > 0 &&
        getKeyEpoch(key) === startEpoch &&
        globalEpoch === startGlobal
      ) {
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
 * when called with no key. Also evicts matching in-flight promises and bumps
 * epochs so stale responses cannot re-populate the cache.
 */
export function invalidateCache(key?: string, prefix = false): void {
  if (!key) {
    globalEpoch += 1;
    valueCache.clear();
    inFlight.clear();
    epochs.clear();
    return;
  }
  if (!prefix) {
    bumpKeyEpoch(key);
    valueCache.delete(key);
    inFlight.delete(key);
    return;
  }
  const matched = new Set<string>();
  for (const k of valueCache.keys()) {
    if (k.startsWith(key)) matched.add(k);
  }
  for (const k of inFlight.keys()) {
    if (k.startsWith(key)) matched.add(k);
  }
  for (const k of epochs.keys()) {
    if (k.startsWith(key)) matched.add(k);
  }
  for (const k of matched) {
    bumpKeyEpoch(k);
    valueCache.delete(k);
    inFlight.delete(k);
  }
}

/**
 * Updates a cache entry in-place after a local mutation so sibling views stay fresh.
 * Bumps the key epoch and evicts stale in-flight promises so slower fetches cannot
 * clobber locally primed state.
 */
export function primeCache<T>(key: string, value: T, ttlMs: number): void {
  bumpKeyEpoch(key);
  inFlight.delete(key);
  if (ttlMs <= 0) {
    valueCache.delete(key);
    return;
  }
  valueCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

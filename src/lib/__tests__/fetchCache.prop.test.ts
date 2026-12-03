import { beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { cachedFetch, invalidateCache, primeCache } from "../fetchCache";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const keyArb = fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.trim().length > 0);
const ttlArb = fc.integer({ min: 5_000, max: 300_000 });

describe("fetchCache async interleaving properties", () => {
  beforeEach(() => {
    invalidateCache();
  });

  it("invalidateCache(key) while P1 is in-flight prevents P1 from populating valueCache and isolates subsequent callers", async () => {
    await fc.assert(
      fc.asyncProperty(
        keyArb,
        ttlArb,
        fc.string(),
        fc.string(),
        fc.boolean(),
        async (key, ttl, staleVal, freshVal, resolveStaleFirst) => {
          invalidateCache();

          const d1 = createDeferred<string>();
          const d2 = createDeferred<string>();

          const p1 = cachedFetch(key, ttl, () => d1.promise);
          invalidateCache(key);

          // Subsequent caller MUST NOT share P1
          const p2 = cachedFetch(key, ttl, () => d2.promise);
          expect(p2).not.toBe(p1);

          if (resolveStaleFirst) {
            d1.resolve(staleVal);
            await p1;
            d2.resolve(freshVal);
            await p2;
          } else {
            d2.resolve(freshVal);
            await p2;
            d1.resolve(staleVal);
            await p1;
          }

          // Cache must hold freshVal (not staleVal) and must not need to refetch
          const sentinel = vi.fn(async () => "should-not-run");
          const cached = await cachedFetch(key, ttl, sentinel);
          expect(cached).toBe(freshVal);
          expect(sentinel).not.toHaveBeenCalled();
        }
      ),
      { numRuns: 100 }
    );
  });

  it("invalidateCache(key) while P1 is in-flight leaves cache empty when P1 resolves later", async () => {
    await fc.assert(
      fc.asyncProperty(keyArb, ttlArb, fc.string(), fc.string(), async (key, ttl, staleVal, nextVal) => {
        invalidateCache();

        const d1 = createDeferred<string>();
        const p1 = cachedFetch(key, ttl, () => d1.promise);
        invalidateCache(key);

        d1.resolve(staleVal);
        expect(await p1).toBe(staleVal);

        const freshFetcher = vi.fn(async () => nextVal);
        const result = await cachedFetch(key, ttl, freshFetcher);
        expect(freshFetcher).toHaveBeenCalledTimes(1);
        expect(result).toBe(nextVal);
      }),
      { numRuns: 100 }
    );
  });

  it("forced refresh fastFn resolving before slowFn is never poisoned when slowFn resolves second", async () => {
    await fc.assert(
      fc.asyncProperty(keyArb, ttlArb, fc.string(), fc.string(), async (key, ttl, slowVal, fastVal) => {
        invalidateCache();

        const dSlow = createDeferred<string>();
        const dFast = createDeferred<string>();

        const pSlow = cachedFetch(key, ttl, () => dSlow.promise);
        const pFast = cachedFetch(key, ttl, () => dFast.promise, true);
        expect(pFast).not.toBe(pSlow);

        dFast.resolve(fastVal);
        expect(await pFast).toBe(fastVal);

        dSlow.resolve(slowVal);
        expect(await pSlow).toBe(slowVal);

        const sentinel = vi.fn(async () => "should-not-run");
        const cached = await cachedFetch(key, ttl, sentinel);
        expect(cached).toBe(fastVal);
        expect(sentinel).not.toHaveBeenCalled();
      }),
      { numRuns: 100 }
    );
  });

  it("arbitrary resolution permutations of concurrent forced refreshes always retain the latest refresh in valueCache", async () => {
    await fc.assert(
      fc.asyncProperty(
        keyArb,
        ttlArb,
        fc.integer({ min: 2, max: 6 }).chain((n) =>
          fc.tuple(
            fc.array(fc.string(), { minLength: n, maxLength: n }),
            fc.shuffledSubarray(
              Array.from({ length: n }, (_, i) => i),
              { minLength: n, maxLength: n }
            )
          )
        ),
        async (key, ttl, [values, resolveOrder]) => {
          invalidateCache();

          const deferreds = values.map(() => createDeferred<string>());
          const promises = deferreds.map((d, idx) =>
            cachedFetch(key, ttl, () => d.promise, idx > 0)
          );

          for (const idx of resolveOrder) {
            deferreds[idx].resolve(values[idx]);
            await promises[idx];
          }

          const expectedWinner = values[values.length - 1];
          const sentinel = vi.fn(async () => "should-not-run");
          const cached = await cachedFetch(key, ttl, sentinel);
          expect(cached).toBe(expectedWinner);
          expect(sentinel).not.toHaveBeenCalled();
        }
      ),
      { numRuns: 100 }
    );
  });

  it("primeCache while P1 is in-flight prevents P1 from overwriting the primed value", async () => {
    await fc.assert(
      fc.asyncProperty(keyArb, ttlArb, fc.string(), fc.string(), async (key, ttl, staleVal, primedVal) => {
        invalidateCache();

        const d1 = createDeferred<string>();
        const p1 = cachedFetch(key, ttl, () => d1.promise);

        primeCache(key, primedVal, ttl);

        d1.resolve(staleVal);
        expect(await p1).toBe(staleVal);

        const sentinel = vi.fn(async () => "should-not-run");
        const cached = await cachedFetch(key, ttl, sentinel);
        expect(cached).toBe(primedVal);
        expect(sentinel).not.toHaveBeenCalled();
      }),
      { numRuns: 100 }
    );
  });

  it("prefix invalidation invalidates all matching cached & in-flight keys without affecting unrelated keys", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("profile:", "notes:", "endgame:", "gacha:"),
        fc.uniqueArray(fc.stringMatching(/^[a-z0-9_-]{1,10}$/), { minLength: 2, maxLength: 5 }),
        fc.uniqueArray(fc.stringMatching(/^[a-z0-9_-]{1,10}$/), { minLength: 2, maxLength: 5 }),
        ttlArb,
        async (prefix, matchSuffixes, otherSuffixes, ttl) => {
          invalidateCache();

          const matchingKeys = matchSuffixes.map((s) => `${prefix}${s}`);
          const unrelatedKeys = otherSuffixes.map((s) => `other:${s}`);

          // Seed first matching & unrelated as cached, remaining as in-flight
          primeCache(matchingKeys[0], `cached:${matchingKeys[0]}`, ttl);
          primeCache(unrelatedKeys[0], `cached:${unrelatedKeys[0]}`, ttl);

          const matchDeferreds = matchingKeys.slice(1).map((k) => {
            const d = createDeferred<string>();
            const p = cachedFetch(k, ttl, () => d.promise);
            return { k, d, p };
          });
          const unrelatedDeferreds = unrelatedKeys.slice(1).map((k) => {
            const d = createDeferred<string>();
            const p = cachedFetch(k, ttl, () => d.promise);
            return { k, d, p };
          });

          invalidateCache(prefix, true);

          // Resolve all in-flight promises after prefix invalidation
          for (const { k, d, p } of matchDeferreds) {
            d.resolve(`stale:${k}`);
            await p;
          }
          for (const { k, d, p } of unrelatedDeferreds) {
            d.resolve(`live:${k}`);
            await p;
          }

          // Every matching key must miss cache and invoke its fetcher
          for (const k of matchingKeys) {
            const fetcher = vi.fn(async () => `fresh:${k}`);
            const val = await cachedFetch(k, ttl, fetcher);
            expect(fetcher).toHaveBeenCalledTimes(1);
            expect(val).toBe(`fresh:${k}`);
          }

          // Every unrelated key must remain cached without refetching
          const sentinel = vi.fn(async () => "should-not-run");
          expect(await cachedFetch(unrelatedKeys[0], ttl, sentinel)).toBe(
            `cached:${unrelatedKeys[0]}`
          );
          for (const { k } of unrelatedDeferreds) {
            expect(await cachedFetch(k, ttl, sentinel)).toBe(`live:${k}`);
          }
          expect(sentinel).not.toHaveBeenCalled();
        }
      ),
      { numRuns: 80 }
    );
  });

  it("evicts rejected promises from inFlight so immediate retries recover cleanly", async () => {
    await fc.assert(
      fc.asyncProperty(keyArb, ttlArb, fc.string(), fc.string(), async (key, ttl, errMsg, recoveredVal) => {
        invalidateCache();

        const dFail = createDeferred<string>();
        const p1 = cachedFetch(key, ttl, () => dFail.promise);
        const dupFetcher = vi.fn(async () => "dup");
        const p1Dup = cachedFetch(key, ttl, dupFetcher);
        expect(p1Dup).toBe(p1);
        expect(dupFetcher).not.toHaveBeenCalled();

        dFail.reject(new Error(errMsg));
        await expect(p1).rejects.toThrow(errMsg);

        // Immediate retry must NOT receive the rejected promise and must recover
        const retryFetcher = vi.fn(async () => recoveredVal);
        const recovered = await cachedFetch(key, ttl, retryFetcher);
        expect(retryFetcher).toHaveBeenCalledTimes(1);
        expect(recovered).toBe(recoveredVal);

        // Recovered value is now cached
        const sentinel = vi.fn(async () => "should-not-run");
        expect(await cachedFetch(key, ttl, sentinel)).toBe(recoveredVal);
        expect(sentinel).not.toHaveBeenCalled();
      }),
      { numRuns: 100 }
    );
  });
});

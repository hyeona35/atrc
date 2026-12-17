export type XFeedTierFilter = "all" | "S" | "A" | "B" | "C" | "D";

export const VALID_X_FEED_TIERS = new Set<XFeedTierFilter>([
  "all",
  "S",
  "A",
  "B",
  "C",
  "D",
]);

export const MAX_CUSTOM_SOURCE_VALUE_LENGTH = 512;

export function parseXFeedTier(raw: string | null): XFeedTierFilter | null {
  if (raw === null) return "all";
  const trimmed = raw.trim();
  if (!trimmed) return "all";
  if (trimmed.toLowerCase() === "all") return "all";
  const upper = trimmed.toUpperCase() as XFeedTierFilter;
  if (upper !== "all" && VALID_X_FEED_TIERS.has(upper)) {
    return upper;
  }
  return null;
}

export function validateCustomSourceValue(
  raw: unknown
): { ok: true; value: string } | { ok: false; reason: string } {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    return { ok: false, reason: "잘못된 소스 형식" };
  }
  if (value.length > MAX_CUSTOM_SOURCE_VALUE_LENGTH) {
    return {
      ok: false,
      reason: `소스 값이 너무 깁니다 (최대 ${MAX_CUSTOM_SOURCE_VALUE_LENGTH}자).`,
    };
  }
  return { ok: true, value };
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

export class BoundedTtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries: number) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError("maxEntries must be a positive integer");
    }
    this.maxEntries = maxEntries;
  }

  get size(): number {
    return this.store.size;
  }

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, now = Date.now()): void {
    this.pruneExpired(now);
    this.store.delete(key);
    if (ttlMs <= 0) return;

    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }

    this.store.set(key, {
      expiresAt: now + ttlMs,
      value,
    });
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (entry.expiresAt <= now) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

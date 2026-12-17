import test from "node:test";
import assert from "node:assert/strict";
import {
  BoundedTtlCache,
  MAX_CUSTOM_SOURCE_VALUE_LENGTH,
  parseXFeedTier,
  validateCustomSourceValue,
} from "../lib/server/xFeedCache.ts";

test("parseXFeedTier allows and normalizes valid tiers", () => {
  assert.equal(parseXFeedTier(null), "all");
  assert.equal(parseXFeedTier(""), "all");
  assert.equal(parseXFeedTier("   "), "all");
  assert.equal(parseXFeedTier("all"), "all");
  assert.equal(parseXFeedTier("ALL"), "all");
  assert.equal(parseXFeedTier(" All "), "all");

  for (const tier of ["S", "A", "B", "C", "D"]) {
    assert.equal(parseXFeedTier(tier), tier);
    assert.equal(parseXFeedTier(tier.toLowerCase()), tier);
    assert.equal(parseXFeedTier(` ${tier.toLowerCase()} `), tier);
  }
});

test("parseXFeedTier rejects unknown tier strings", () => {
  assert.equal(parseXFeedTier("inert-cache-probe-0"), null);
  assert.equal(parseXFeedTier("E"), null);
  assert.equal(parseXFeedTier("S+"), null);
  assert.equal(parseXFeedTier("all;drop"), null);
});

test("validateCustomSourceValue enforces non-empty and max length", () => {
  assert.equal(validateCustomSourceValue("").ok, false);
  assert.equal(validateCustomSourceValue("   ").ok, false);
  assert.equal(validateCustomSourceValue(null).ok, false);

  const exactMax = "a".repeat(MAX_CUSTOM_SOURCE_VALUE_LENGTH);
  const okRes = validateCustomSourceValue(`  ${exactMax}  `);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.value.length, MAX_CUSTOM_SOURCE_VALUE_LENGTH);
  }

  const tooLong = "a".repeat(MAX_CUSTOM_SOURCE_VALUE_LENGTH + 1);
  const failRes = validateCustomSourceValue(tooLong);
  assert.equal(failRes.ok, false);
});

test("BoundedTtlCache evicts expired entries on read and write", () => {
  const cache = new BoundedTtlCache(4);
  cache.set("k1", "v1", 1000, 100);
  cache.set("k2", "v2", 5000, 100);

  assert.equal(cache.get("k1", 1099), "v1");
  // At exact expiry timestamp (expiresAt <= now), entry is deleted on read
  assert.equal(cache.get("k1", 1100), undefined);
  assert.equal(cache.size, 1);

  // Expired entry is pruned on write before enforcing capacity
  cache.set("k3", "v3", 1000, 1100);
  cache.set("k4", "v4", 1000, 1100);
  cache.set("k5", "v5", 1000, 1100);
  assert.equal(cache.size, 4);

  // At t=2200, k3/k4/k5 are expired while k2 is still valid
  cache.set("k6", "v6", 1000, 2200);
  assert.equal(cache.size, 2);
  assert.equal(cache.get("k2", 2200), "v2");
  assert.equal(cache.get("k6", 2200), "v6");
});

test("BoundedTtlCache caps entries and evicts oldest keys under 450+ inserts", () => {
  const cache = new BoundedTtlCache(200);
  const now = 10_000;
  for (let i = 0; i < 452; i += 1) {
    cache.set(`probe-${i}`, { updatedAt: i }, 60_000, now);
  }

  assert.equal(cache.size, 200);
  assert.equal(cache.get("probe-0", now), undefined);
  assert.equal(cache.get("probe-251", now), undefined);
  assert.deepEqual(cache.get("probe-252", now), { updatedAt: 252 });
  assert.deepEqual(cache.get("probe-451", now), { updatedAt: 451 });
});

test("BoundedTtlCache refreshes recency on read (LRU)", () => {
  const cache = new BoundedTtlCache(2);
  cache.set("a", 1, 10_000, 100);
  cache.set("b", 2, 10_000, 100);

  // Touch "a" so "b" becomes least-recently used
  assert.equal(cache.get("a", 100), 1);

  cache.set("c", 3, 10_000, 100);
  assert.equal(cache.size, 2);
  assert.equal(cache.get("a", 100), 1);
  assert.equal(cache.get("b", 100), undefined);
  assert.equal(cache.get("c", 100), 3);
});

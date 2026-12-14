import type { InfluencerTier } from "@/lib/data/eventHorizonData";
import {
  ENSEMBLE_CLOCKS,
  INFLUENCER_ACCOUNTS,
} from "@/lib/data/eventHorizonData";
import type {
  LiveFrontierModel,
  LiveIntelPayload,
  LiveSignalItem,
  PredictionMarketItem,
} from "@/lib/server/liveIntel";

export const ATRC_STORE_EVENT = "atrc-store-change";

const LEGACY_BOOKMARKS_KEY = "eh_signal_bookmarks_v1";
const LEGACY_WATCHLIST_KEY = "eh_watchlist_keywords_v1";

const KEYS = {
  savedSignals: "atrc_saved_signals_v1",
  savedSocial: "atrc_saved_social_v1",
  savedModels: "atrc_saved_models_v1",
  customFeeds: "atrc_custom_feeds_v1",
  myForecast: "atrc_my_forecast_v1",
  visitState: "atrc_visit_state_v1",
  notificationPrefs: "atrc_notification_prefs_v1",
  historyLedger: "atrc_history_ledger_v1",
} as const;

export const DEFAULT_WATCHLIST_KEYWORDS = ["Opus", "METR", "ARC-AGI", "Mistral"];
export const MAX_CUSTOM_FEEDS = 10;
export const MAX_TAGS_PER_ITEM = 6;
export const MAX_NOTE_LENGTH = 280;
export const PRESET_RESEARCH_TAGS = [
  "AGI",
  "추론",
  "에이전트",
  "오픈웨이트",
  "인프라",
  "안전",
  "논문",
] as const;

export interface SavedSignalSnapshot {
  id: string;
  titleKo: string;
  sourceName: string;
  signalGrade: string;
  summaryKo: string;
  url: string;
  publishedIso: string;
  savedAtIso: string;
  note?: string;
  tags?: string[];
}

export interface SavedSocialSnapshot {
  id: string;
  authorName: string;
  handle: string;
  tier: InfluencerTier;
  sourceLabel: string;
  summaryKo: string;
  url: string;
  createdAtIso: string;
  savedAtIso: string;
  note?: string;
  tags?: string[];
}

export interface SavedModelSnapshot {
  id: string;
  name: string;
  provider: string;
  contextLength: number;
  promptPricePerMillion: string;
  completionPricePerMillion: string;
  isOpenWeight?: boolean;
  savedAtIso: string;
  note?: string;
  tags?: string[];
}

export type CustomFeedKind = "bluesky" | "rss" | "x";

export interface CustomFeedSource {
  id: string;
  kind: CustomFeedKind;
  value: string; // Bluesky handle, HTTPS RSS URL, or X handle
  label: string;
  tier: InfluencerTier;
  addedAtIso: string;
}

export interface MyForecastState {
  seedRsi?: string; // "YYYY-MM"
  agi?: string; // "YYYY-MM"
  rsi?: string; // "YYYY-MM"
  asi?: string; // "YYYY-MM"
  note?: string;
  updatedAtIso?: string;
}

export interface VisitDeltaState {
  lastVisitedIso: string | null;
  previousVisitedIso: string | null;
  seenSignalIds: string[];
}

export interface NotificationPrefs {
  enabled: boolean;
  notifiedIds: string[];
}

export interface TelemetryHistoryEntry {
  timestampIso: string;
  polymarketOdds: Record<string, number>;
  medianBlendedPrice: number | null;
  liveModelsCount: number;
  openWeightCount: number;
  reasoningPaperRatioPercent: number;
  signalsCount: number;
}

export interface AtrcBackupPayload {
  schema: "atrc-backup-v1";
  exportedAtIso: string;
  savedSignals: SavedSignalSnapshot[];
  savedSocial: SavedSocialSnapshot[];
  savedModels: SavedModelSnapshot[];
  watchlistKeywords: string[];
  customFeeds: CustomFeedSource[];
  myForecast: MyForecastState;
  notificationPrefs: NotificationPrefs;
  historyLedger?: TelemetryHistoryEntry[];
}

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function emitStoreChange(): void {
  if (!isBrowser()) return;
  window.dispatchEvent(new CustomEvent(ATRC_STORE_EVENT));
}

function readJson<T>(key: string, fallback: T): T {
  if (!isBrowser()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
}

// ---------- Saved Signals (syncs with legacy eh_signal_bookmarks_v1) ----------

export function readSavedSignalIds(): string[] {
  const snapshots = readSavedSignals();
  const legacyIds = readJson<string[]>(LEGACY_BOOKMARKS_KEY, []);
  const set = new Set<string>([
    ...snapshots.map((s) => s.id),
    ...(Array.isArray(legacyIds)
      ? legacyIds.filter((x) => typeof x === "string")
      : []),
  ]);
  return Array.from(set);
}

export function readSavedSignals(): SavedSignalSnapshot[] {
  const parsed = readJson<unknown>(KEYS.savedSignals, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (x): x is SavedSignalSnapshot =>
      typeof x === "object" &&
      x !== null &&
      typeof (x as SavedSignalSnapshot).id === "string" &&
      typeof (x as SavedSignalSnapshot).url === "string"
  );
}

export function toggleSavedSignal(item: LiveSignalItem): boolean {
  const existing = readSavedSignals();
  const legacyIds = new Set(readSavedSignalIds());
  const alreadySaved = legacyIds.has(item.id);

  if (alreadySaved) {
    const nextSnapshots = existing.filter((s) => s.id !== item.id);
    legacyIds.delete(item.id);
    writeJson(KEYS.savedSignals, nextSnapshots);
    writeJson(LEGACY_BOOKMARKS_KEY, Array.from(legacyIds).slice(-120));
    emitStoreChange();
    return false;
  }

  const snapshot: SavedSignalSnapshot = {
    id: item.id,
    titleKo: item.titleKo,
    sourceName: item.sourceName,
    signalGrade: item.signalGrade,
    summaryKo: item.summaryKo,
    url: item.url,
    publishedIso: item.publishedIso,
    savedAtIso: new Date().toISOString(),
  };
  const nextSnapshots = [
    snapshot,
    ...existing.filter((s) => s.id !== item.id),
  ].slice(0, 120);
  legacyIds.add(item.id);
  writeJson(KEYS.savedSignals, nextSnapshots);
  writeJson(LEGACY_BOOKMARKS_KEY, Array.from(legacyIds).slice(-120));
  emitStoreChange();
  return true;
}

export function removeSavedSignalById(id: string): void {
  const next = readSavedSignals().filter((s) => s.id !== id);
  const legacy = readSavedSignalIds().filter((x) => x !== id);
  writeJson(KEYS.savedSignals, next);
  writeJson(LEGACY_BOOKMARKS_KEY, legacy);
  emitStoreChange();
}

export function restoreSavedSignal(snapshot: SavedSignalSnapshot): void {
  const existing = readSavedSignals().filter((s) => s.id !== snapshot.id);
  const next = [snapshot, ...existing].slice(0, 120);
  const legacy = Array.from(new Set([snapshot.id, ...readSavedSignalIds()])).slice(0, 120);
  writeJson(KEYS.savedSignals, next);
  writeJson(LEGACY_BOOKMARKS_KEY, legacy);
  emitStoreChange();
}

/** Backfill snapshots if user had legacy IDs before v1 snapshot store existed */
export function syncLegacySignalSnapshots(liveSignals: LiveSignalItem[]): void {
  if (!isBrowser() || liveSignals.length === 0) return;
  const legacyIds = readJson<string[]>(LEGACY_BOOKMARKS_KEY, []);
  if (!Array.isArray(legacyIds) || legacyIds.length === 0) return;

  const existing = readSavedSignals();
  const existingIds = new Set(existing.map((s) => s.id));
  const missingIds = legacyIds.filter((id) => !existingIds.has(id));
  if (missingIds.length === 0) return;

  const byId = new Map(liveSignals.map((s) => [s.id, s]));
  const added: SavedSignalSnapshot[] = [];
  for (const id of missingIds) {
    const sig = byId.get(id);
    if (!sig) continue;
    added.push({
      id: sig.id,
      titleKo: sig.titleKo,
      sourceName: sig.sourceName,
      signalGrade: sig.signalGrade,
      summaryKo: sig.summaryKo,
      url: sig.url,
      publishedIso: sig.publishedIso,
      savedAtIso: new Date().toISOString(),
    });
  }
  if (added.length > 0) {
    writeJson(KEYS.savedSignals, [...added, ...existing].slice(0, 120));
    emitStoreChange();
  }
}

// ---------- Saved Social / X Posts ----------

export function readSavedSocialPosts(): SavedSocialSnapshot[] {
  const parsed = readJson<unknown>(KEYS.savedSocial, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (x): x is SavedSocialSnapshot =>
      typeof x === "object" &&
      x !== null &&
      typeof (x as SavedSocialSnapshot).id === "string" &&
      typeof (x as SavedSocialSnapshot).url === "string"
  );
}

export function toggleSavedSocialPost(post: Omit<SavedSocialSnapshot, "savedAtIso">): boolean {
  const existing = readSavedSocialPosts();
  const exists = existing.some((p) => p.id === post.id);
  if (exists) {
    writeJson(
      KEYS.savedSocial,
      existing.filter((p) => p.id !== post.id)
    );
    emitStoreChange();
    return false;
  }
  const next: SavedSocialSnapshot[] = [
    { ...post, savedAtIso: new Date().toISOString() },
    ...existing,
  ].slice(0, 120);
  writeJson(KEYS.savedSocial, next);
  emitStoreChange();
  return true;
}

export function removeSavedSocialById(id: string): void {
  writeJson(
    KEYS.savedSocial,
    readSavedSocialPosts().filter((p) => p.id !== id)
  );
  emitStoreChange();
}

export function restoreSavedSocialPost(snapshot: SavedSocialSnapshot): void {
  const existing = readSavedSocialPosts().filter((p) => p.id !== snapshot.id);
  writeJson(KEYS.savedSocial, [snapshot, ...existing].slice(0, 120));
  emitStoreChange();
}

// ---------- Saved Frontier Models ----------

export function readSavedModels(): SavedModelSnapshot[] {
  const parsed = readJson<unknown>(KEYS.savedModels, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (x): x is SavedModelSnapshot =>
      typeof x === "object" &&
      x !== null &&
      typeof (x as SavedModelSnapshot).id === "string"
  );
}

export function toggleSavedModel(model: LiveFrontierModel): boolean {
  const existing = readSavedModels();
  const exists = existing.some((m) => m.id === model.id);
  if (exists) {
    writeJson(
      KEYS.savedModels,
      existing.filter((m) => m.id !== model.id)
    );
    emitStoreChange();
    return false;
  }
  const next: SavedModelSnapshot[] = [
    {
      id: model.id,
      name: model.name,
      provider: model.provider,
      contextLength: model.contextLength,
      promptPricePerMillion: model.promptPricePerMillion,
      completionPricePerMillion: model.completionPricePerMillion,
      isOpenWeight: model.isOpenWeight,
      savedAtIso: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, 60);
  writeJson(KEYS.savedModels, next);
  emitStoreChange();
  return true;
}

export function removeSavedModelById(id: string): void {
  writeJson(
    KEYS.savedModels,
    readSavedModels().filter((m) => m.id !== id)
  );
  emitStoreChange();
}

export function restoreSavedModel(snapshot: SavedModelSnapshot): void {
  const existing = readSavedModels().filter((m) => m.id !== snapshot.id);
  writeJson(KEYS.savedModels, [snapshot, ...existing].slice(0, 60));
  emitStoreChange();
}

// ---------- Personal Research Notes & Tags for Saved Hub ----------

export type SavedItemKind = "signal" | "social" | "model";

export function sanitizeResearchNote(note: unknown): string | undefined {
  if (typeof note !== "string") return undefined;
  const cleaned = note.trim().slice(0, MAX_NOTE_LENGTH);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function sanitizeResearchTags(tags: unknown): string[] | undefined {
  if (!Array.isArray(tags)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const cleaned = raw.replace(/^#+/, "").trim().replace(/\s+/g, " ").slice(0, 20);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_TAGS_PER_ITEM) break;
  }
  return out.length > 0 ? out : undefined;
}

export function updateSavedItemMeta(
  kind: SavedItemKind,
  id: string,
  patch: { note?: string; tags?: string[] }
): { prevNote?: string; prevTags?: string[] } | null {
  const nextNote = sanitizeResearchNote(patch.note);
  const nextTags = sanitizeResearchTags(patch.tags);

  if (kind === "signal") {
    const items = readSavedSignals();
    const target = items.find((s) => s.id === id);
    if (!target) return null;
    const prev = { prevNote: target.note, prevTags: target.tags };
    const updated = items.map((s) =>
      s.id === id
        ? {
            ...s,
            note: nextNote,
            tags: nextTags,
          }
        : s
    );
    writeJson(KEYS.savedSignals, updated);
    emitStoreChange();
    return prev;
  }

  if (kind === "social") {
    const items = readSavedSocialPosts();
    const target = items.find((p) => p.id === id);
    if (!target) return null;
    const prev = { prevNote: target.note, prevTags: target.tags };
    const updated = items.map((p) =>
      p.id === id
        ? {
            ...p,
            note: nextNote,
            tags: nextTags,
          }
        : p
    );
    writeJson(KEYS.savedSocial, updated);
    emitStoreChange();
    return prev;
  }

  const items = readSavedModels();
  const target = items.find((m) => m.id === id);
  if (!target) return null;
  const prev = { prevNote: target.note, prevTags: target.tags };
  const updated = items.map((m) =>
    m.id === id
      ? {
          ...m,
          note: nextNote,
          tags: nextTags,
        }
      : m
  );
  writeJson(KEYS.savedModels, updated);
  emitStoreChange();
  return prev;
}

// ---------- Watchlist Keywords (shared with SignalRadarColumn) ----------

export function readWatchlistKeywords(): string[] {
  if (!isBrowser()) return DEFAULT_WATCHLIST_KEYWORDS;
  try {
    const raw = window.localStorage.getItem(LEGACY_WATCHLIST_KEY);
    if (raw === null) return DEFAULT_WATCHLIST_KEYWORDS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : DEFAULT_WATCHLIST_KEYWORDS;
  } catch {
    return DEFAULT_WATCHLIST_KEYWORDS;
  }
}

export function writeWatchlistKeywords(keywords: string[]): void {
  const cleaned = Array.from(
    new Set(keywords.map((k) => k.trim()).filter((k) => k.length >= 2))
  ).slice(0, 20);
  writeJson(LEGACY_WATCHLIST_KEY, cleaned);
  emitStoreChange();
}

export function matchSignalWatchlist(
  item: LiveSignalItem,
  keywords: string[]
): string | null {
  if (keywords.length === 0) return null;
  const hay =
    `${item.titleKo} ${item.summaryKo} ${item.titleOriginal} ${item.sourceName}`.toLowerCase();
  for (const kw of keywords) {
    const clean = kw.trim();
    if (clean.length >= 2 && hay.includes(clean.toLowerCase())) {
      return clean;
    }
  }
  return null;
}

// ---------- Custom User Feeds (Bluesky / RSS / X) ----------

export function readCustomFeeds(): CustomFeedSource[] {
  const parsed = readJson<unknown>(KEYS.customFeeds, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (x): x is CustomFeedSource =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as CustomFeedSource).id === "string" &&
        typeof (x as CustomFeedSource).value === "string" &&
        ["bluesky", "rss", "x"].includes((x as CustomFeedSource).kind)
    )
    .slice(0, MAX_CUSTOM_FEEDS);
}

export function addCustomFeed(
  input: Omit<CustomFeedSource, "id" | "addedAtIso">
): { ok: boolean; error?: string; feeds: CustomFeedSource[] } {
  const existing = readCustomFeeds();
  if (existing.length >= MAX_CUSTOM_FEEDS) {
    return {
      ok: false,
      error: `커스텀 피드는 최대 ${MAX_CUSTOM_FEEDS}개까지 등록할 수 있습니다.`,
      feeds: existing,
    };
  }

  let normalizedValue = input.value.trim();
  if (input.kind === "x" || input.kind === "bluesky") {
    normalizedValue = normalizedValue.replace(/^@/, "").toLowerCase();
  }

  if (input.kind === "bluesky") {
    if (!/^[a-z0-9][a-z0-9.-]{1,118}[a-z0-9]$/i.test(normalizedValue) || !normalizedValue.includes(".")) {
      return {
        ok: false,
        error: "올바른 Bluesky 핸들 형식이 아닙니다 (예: metr.org 또는 user.bsky.social).",
        feeds: existing,
      };
    }
  } else if (input.kind === "x") {
    if (!/^[a-z0-9_]{1,15}$/i.test(normalizedValue)) {
      return {
        ok: false,
        error: "올바른 X 핸들 형식이 아닙니다 (영문·숫자·밑줄 1~15자).",
        feeds: existing,
      };
    }
  } else if (input.kind === "rss") {
    try {
      const parsed = new URL(normalizedValue);
      if (parsed.protocol !== "https:") {
        return {
          ok: false,
          error: "RSS/Atom 주소는 보안을 위해 HTTPS(https://)만 등록할 수 있습니다.",
          feeds: existing,
        };
      }
      normalizedValue = parsed.toString();
    } catch {
      return {
        ok: false,
        error: "유효한 HTTPS RSS 또는 Atom 피드 URL을 입력해 주세요.",
        feeds: existing,
      };
    }
  }

  const dup = existing.some(
    (f) => f.kind === input.kind && f.value.toLowerCase() === normalizedValue.toLowerCase()
  );
  if (dup) {
    return {
      ok: false,
      error: "이미 등록된 피드입니다.",
      feeds: existing,
    };
  }

  const label =
    input.label.trim() ||
    (input.kind === "rss"
      ? new URL(normalizedValue).hostname.replace(/^www\./, "")
      : `@${normalizedValue}`);

  const next: CustomFeedSource[] = [
    {
      id: `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      kind: input.kind,
      value: normalizedValue,
      label,
      tier: input.tier,
      addedAtIso: new Date().toISOString(),
    },
    ...existing,
  ];
  writeJson(KEYS.customFeeds, next);
  emitStoreChange();
  return { ok: true, feeds: next };
}

export function removeCustomFeed(id: string): CustomFeedSource[] {
  const next = readCustomFeeds().filter((f) => f.id !== id);
  writeJson(KEYS.customFeeds, next);
  emitStoreChange();
  return next;
}

export function restoreCustomFeed(source: CustomFeedSource): CustomFeedSource[] {
  const existing = readCustomFeeds().filter((f) => f.id !== source.id);
  const next = [source, ...existing].slice(0, MAX_CUSTOM_FEEDS);
  writeJson(KEYS.customFeeds, next);
  emitStoreChange();
  return next;
}

// ---------- My Arrival Forecast ----------

const YEAR_MONTH_RX = /^20[2-4][0-9]-(0[1-9]|1[0-2])$/;

export function isValidYearMonth(val?: string | null): val is string {
  return typeof val === "string" && YEAR_MONTH_RX.test(val.trim());
}

export function readMyForecast(): MyForecastState {
  const parsed = readJson<MyForecastState>(KEYS.myForecast, {});
  const out: MyForecastState = {};
  if (isValidYearMonth(parsed.seedRsi)) out.seedRsi = parsed.seedRsi;
  if (isValidYearMonth(parsed.agi)) out.agi = parsed.agi;
  if (isValidYearMonth(parsed.rsi)) out.rsi = parsed.rsi;
  if (isValidYearMonth(parsed.asi)) out.asi = parsed.asi;
  if (typeof parsed.note === "string" && parsed.note.trim()) {
    out.note = parsed.note.trim().slice(0, 120);
  }
  if (typeof parsed.updatedAtIso === "string") {
    out.updatedAtIso = parsed.updatedAtIso;
  }
  return out;
}

export function writeMyForecast(forecast: MyForecastState): void {
  const cleaned: MyForecastState = {
    ...(isValidYearMonth(forecast.seedRsi) ? { seedRsi: forecast.seedRsi } : {}),
    ...(isValidYearMonth(forecast.agi) ? { agi: forecast.agi } : {}),
    ...(isValidYearMonth(forecast.rsi) ? { rsi: forecast.rsi } : {}),
    ...(isValidYearMonth(forecast.asi) ? { asi: forecast.asi } : {}),
    ...(forecast.note?.trim() ? { note: forecast.note.trim().slice(0, 120) } : {}),
    updatedAtIso: new Date().toISOString(),
  };
  writeJson(KEYS.myForecast, cleaned);
  emitStoreChange();
}

export function clearMyForecast(): void {
  writeJson(KEYS.myForecast, {});
  emitStoreChange();
}

// ---------- Visit Delta State ("마지막 방문 이후 +N건") ----------

export function readVisitState(): VisitDeltaState {
  const parsed = readJson<VisitDeltaState>(KEYS.visitState, {
    lastVisitedIso: null,
    previousVisitedIso: null,
    seenSignalIds: [],
  });
  return {
    lastVisitedIso:
      typeof parsed.lastVisitedIso === "string" ? parsed.lastVisitedIso : null,
    previousVisitedIso:
      typeof parsed.previousVisitedIso === "string"
        ? parsed.previousVisitedIso
        : null,
    seenSignalIds: Array.isArray(parsed.seenSignalIds)
      ? parsed.seenSignalIds.filter((x) => typeof x === "string")
      : [],
  };
}

/**
 * Call once per browser session (guarded via sessionStorage) to rotate
 * lastVisitedIso -> previousVisitedIso while preserving seenSignalIds for delta comparison.
 */
export function initializeSessionVisitTracker(): VisitDeltaState {
  if (!isBrowser()) {
    return { lastVisitedIso: null, previousVisitedIso: null, seenSignalIds: [] };
  }

  const SESSION_INIT_KEY = "atrc_session_visit_initialized_v1";
  const current = readVisitState();

  if (window.sessionStorage.getItem(SESSION_INIT_KEY)) {
    return current;
  }

  window.sessionStorage.setItem(SESSION_INIT_KEY, "1");
  const nowIso = new Date().toISOString();
  const next: VisitDeltaState = {
    previousVisitedIso: current.lastVisitedIso,
    lastVisitedIso: nowIso,
    seenSignalIds: current.seenSignalIds,
  };
  writeJson(KEYS.visitState, next);
  return next;
}

export function markSignalsAsSeen(signalIds: string[]): void {
  if (!isBrowser()) return;
  const current = readVisitState();
  const merged = Array.from(new Set([...signalIds, ...current.seenSignalIds])).slice(
    0,
    250
  );
  const nowIso = new Date().toISOString();
  writeJson(KEYS.visitState, {
    previousVisitedIso: nowIso,
    lastVisitedIso: nowIso,
    seenSignalIds: merged,
  });
  emitStoreChange();
}

export function computeNewSignalIds(
  signals: LiveSignalItem[],
  visitState: VisitDeltaState
): Set<string> {
  const seenSet = new Set(visitState.seenSignalIds);
  const prevMs = visitState.previousVisitedIso
    ? Date.parse(visitState.previousVisitedIso)
    : NaN;

  // On a brand-new visitor's first visit, seed seen list gently rather than flagging all 25 as "new since last visit"
  if (!visitState.previousVisitedIso && seenSet.size === 0) {
    return new Set();
  }

  const fresh = new Set<string>();
  for (const sig of signals) {
    if (seenSet.size > 0) {
      if (!seenSet.has(sig.id)) fresh.add(sig.id);
    } else if (Number.isFinite(prevMs)) {
      const pubMs = Date.parse(sig.publishedIso);
      if (Number.isFinite(pubMs) && pubMs > prevMs) fresh.add(sig.id);
    }
  }
  return fresh;
}

// ---------- Browser Notifications ----------

export function readNotificationPrefs(): NotificationPrefs {
  const parsed = readJson<NotificationPrefs>(KEYS.notificationPrefs, {
    enabled: false,
    notifiedIds: [],
  });
  return {
    enabled: Boolean(parsed.enabled),
    notifiedIds: Array.isArray(parsed.notifiedIds)
      ? parsed.notifiedIds.filter((x) => typeof x === "string")
      : [],
  };
}

export function setNotificationEnabled(enabled: boolean): void {
  const current = readNotificationPrefs();
  writeJson(KEYS.notificationPrefs, {
    ...current,
    enabled,
  });
  emitStoreChange();
}

export function dispatchKeywordBrowserNotifications(
  signals: LiveSignalItem[],
  keywords: string[]
): number {
  if (!isBrowser() || typeof Notification === "undefined") return 0;
  if (Notification.permission !== "granted") return 0;

  const prefs = readNotificationPrefs();
  if (!prefs.enabled || keywords.length === 0) return 0;

  const notifiedSet = new Set(prefs.notifiedIds);
  const toNotify: Array<{ signal: LiveSignalItem; keyword: string }> = [];

  for (const sig of signals) {
    if (sig.isHypeWarning || notifiedSet.has(sig.id)) continue;
    const matched = matchSignalWatchlist(sig, keywords);
    if (matched) {
      toNotify.push({ signal: sig, keyword: matched });
    }
    if (toNotify.length >= 3) break;
  }

  if (toNotify.length === 0) return 0;

  if (toNotify.length === 1) {
    const first = toNotify[0]!;
    try {
      new Notification(`ATRC 키워드 포착 · ${first.keyword}`, {
        body: `[${first.signal.sourceName}] ${first.signal.titleKo}`,
        icon: "/icon-192.png",
        tag: `atrc-kw-${first.signal.id}`,
      });
    } catch {
      // Some mobile browsers require ServiceWorkerRegistration.showNotification
    }
  } else {
    const first = toNotify[0]!;
    try {
      new Notification(`ATRC 관심 키워드 ${toNotify.length}건 포착`, {
        body: `[${first.keyword}] ${first.signal.titleKo} 외 ${toNotify.length - 1}건`,
        icon: "/icon-192.png",
        tag: `atrc-kw-batch-${Date.now()}`,
      });
    } catch {
      // Ignore notification construction failure
    }
  }

  const nextNotified = [
    ...toNotify.map((t) => t.signal.id),
    ...prefs.notifiedIds,
  ].slice(0, 200);
  writeJson(KEYS.notificationPrefs, {
    ...prefs,
    notifiedIds: nextNotified,
  });
  return toNotify.length;
}

// ---------- Historical Telemetry Ledger (Privacy-First Local Store) ----------

const MAX_HISTORY_ENTRIES = 60;

function parseUsdPriceSimple(label: string): number | null {
  if (label === "무료") return 0;
  if (!label.startsWith("$")) return null;
  const num = Number.parseFloat(label.slice(1));
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function sanitizeHistoryEntry(raw: unknown): TelemetryHistoryEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<TelemetryHistoryEntry>;
  if (typeof obj.timestampIso !== "string") return null;
  const odds: Record<string, number> = {};
  if (obj.polymarketOdds && typeof obj.polymarketOdds === "object") {
    for (const [k, v] of Object.entries(obj.polymarketOdds)) {
      if (typeof k === "string" && typeof v === "number" && Number.isFinite(v)) {
        odds[k] = v;
      }
    }
  }
  return {
    timestampIso: obj.timestampIso,
    polymarketOdds: odds,
    medianBlendedPrice:
      typeof obj.medianBlendedPrice === "number" && Number.isFinite(obj.medianBlendedPrice)
        ? obj.medianBlendedPrice
        : null,
    liveModelsCount:
      typeof obj.liveModelsCount === "number" && Number.isFinite(obj.liveModelsCount)
        ? obj.liveModelsCount
        : 0,
    openWeightCount:
      typeof obj.openWeightCount === "number" && Number.isFinite(obj.openWeightCount)
        ? obj.openWeightCount
        : 0,
    reasoningPaperRatioPercent:
      typeof obj.reasoningPaperRatioPercent === "number" &&
      Number.isFinite(obj.reasoningPaperRatioPercent)
        ? obj.reasoningPaperRatioPercent
        : 0,
    signalsCount:
      typeof obj.signalsCount === "number" && Number.isFinite(obj.signalsCount)
        ? obj.signalsCount
        : 0,
  };
}

export function readHistoryLedger(): TelemetryHistoryEntry[] {
  const parsed = readJson<unknown>(KEYS.historyLedger, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map(sanitizeHistoryEntry)
    .filter((e): e is TelemetryHistoryEntry => e !== null)
    .slice(-MAX_HISTORY_ENTRIES);
}

export function recordTelemetrySnapshot(
  payload: LiveIntelPayload
): TelemetryHistoryEntry[] {
  if (!isBrowser()) return [];
  const existing = readHistoryLedger();
  const timestampIso =
    typeof payload.updatedAtIso === "string" && Number.isFinite(Date.parse(payload.updatedAtIso))
      ? payload.updatedAtIso
      : new Date().toISOString();

  const polymarketOdds: Record<string, number> = {};
  for (const pm of payload.predictionMarkets ?? []) {
    if (typeof pm.id === "string" && Number.isFinite(pm.yesProbabilityPercent)) {
      polymarketOdds[pm.id] = Math.round(pm.yesProbabilityPercent * 10) / 10;
    }
  }

  const blendedPrices = (payload.liveModels ?? [])
    .map((m) => {
      const pIn = parseUsdPriceSimple(m.promptPricePerMillion);
      const pOut = parseUsdPriceSimple(m.completionPricePerMillion);
      if (pIn === null && pOut === null) return null;
      return ((pIn ?? 0) * 3 + (pOut ?? pIn ?? 0)) / 4;
    })
    .filter((v): v is number => v !== null && Number.isFinite(v))
    .sort((a, b) => a - b);

  const medianBlendedPrice =
    blendedPrices.length > 0
      ? Math.round(blendedPrices[Math.floor(blendedPrices.length / 2)]! * 1000) / 1000
      : null;

  const entry: TelemetryHistoryEntry = {
    timestampIso,
    polymarketOdds,
    medianBlendedPrice,
    liveModelsCount: payload.liveModels?.length ?? 0,
    openWeightCount: (payload.liveModels ?? []).filter((m) => m.isOpenWeight).length,
    reasoningPaperRatioPercent:
      payload.stats?.reasoningAndAgentPaperRatioPercent ?? 0,
    signalsCount: payload.signals?.length ?? 0,
  };

  const latest = existing[existing.length - 1];
  let next: TelemetryHistoryEntry[];
  if (latest) {
    const bucketMs = 4 * 3600 * 1000;
    const prevBucket = Math.floor(Date.parse(latest.timestampIso) / bucketMs);
    const curBucket = Math.floor(Date.parse(entry.timestampIso) / bucketMs);
    const hasSignificantOddMove = Object.entries(entry.polymarketOdds).some(
      ([id, pct]) => {
        const oldPct = latest.polymarketOdds[id];
        return typeof oldPct === "number" && Math.abs(pct - oldPct) >= 0.5;
      }
    );
    if (
      prevBucket === curBucket &&
      !hasSignificantOddMove &&
      latest.liveModelsCount === entry.liveModelsCount
    ) {
      next = [...existing.slice(0, -1), entry];
    } else {
      next = [...existing, entry].slice(-MAX_HISTORY_ENTRIES);
    }
  } else {
    next = [entry];
  }

  writeJson(KEYS.historyLedger, next);
  emitStoreChange();
  return next;
}

export function getMarketOddsSeries(
  marketId: string,
  ledger: TelemetryHistoryEntry[]
): { points: number[]; deltaPp: number | null } {
  const points: number[] = [];
  for (const item of ledger) {
    const val = item.polymarketOdds[marketId];
    if (typeof val === "number" && Number.isFinite(val)) {
      points.push(val);
    }
  }
  const deltaPp =
    points.length >= 2
      ? Math.round((points[points.length - 1]! - points[points.length - 2]!) * 10) / 10
      : null;
  return { points, deltaPp };
}

export function clearHistoryLedger(): TelemetryHistoryEntry[] {
  const prev = readHistoryLedger();
  writeJson(KEYS.historyLedger, []);
  emitStoreChange();
  return prev;
}

export function restoreHistoryLedger(entries: TelemetryHistoryEntry[]): void {
  const cleaned = entries
    .map(sanitizeHistoryEntry)
    .filter((e): e is TelemetryHistoryEntry => e !== null)
    .slice(-MAX_HISTORY_ENTRIES);
  writeJson(KEYS.historyLedger, cleaned);
  emitStoreChange();
}

// ---------- Morning Briefing Markdown Generator ----------

export function generateMorningBriefingMarkdown(params: {
  signals: LiveSignalItem[];
  predictionMarkets: PredictionMarketItem[];
  newSignalIds: Set<string>;
  myForecast: MyForecastState;
  savedSignals: SavedSignalSnapshot[];
  savedSocial: SavedSocialSnapshot[];
  dailyDigestKo?: string;
  historyLedger?: TelemetryHistoryEntry[];
}): string {
  const today = new Date().toISOString().slice(0, 10);
  const lines: string[] = [];
  lines.push(`# ATRC AI 특이점 관측 브리핑 (${today})`);
  lines.push("");

  // 1. Arrival Clocks + Personal Comparison
  lines.push("## 1. 주요 임계점 도달 기준선");
  const forecastMap: Record<string, string | undefined> = {
    "seed-rsi": params.myForecast.seedRsi,
    agi: params.myForecast.agi,
    rsi: params.myForecast.rsi,
    asi: params.myForecast.asi,
  };

  for (const clk of ENSEMBLE_CLOCKS) {
    const myDate = forecastMap[clk.id];
    const myTail = myDate ? ` · 내 예측 ${myDate.replace("-", ".")}` : "";
    lines.push(`- **${clk.shortCode}**: 기준선 ${clk.shortDateLabel}${myTail}`);
  }
  if (params.myForecast.note) {
    lines.push(`- 개인 메모: ${params.myForecast.note}`);
  }
  lines.push("");

  // 2. Daily Digest + New Signals
  if (params.dailyDigestKo) {
    lines.push("## 2. 오늘의 핵심 요약");
    lines.push(params.dailyDigestKo);
    lines.push("");
  }

  const freshSignals = params.signals.filter((s) => params.newSignalIds.has(s.id));
  const highlightedSignals = (
    freshSignals.length > 0 ? freshSignals : params.signals
  )
    .filter((s) => !s.isHypeWarning)
    .slice(0, 5);

  lines.push(
    freshSignals.length > 0
      ? `## 3. 마지막 방문 이후 신규 시그널 (${freshSignals.length}건 중 상위 ${highlightedSignals.length}건)`
      : `## 3. 최신 검증 시그널 (상위 ${highlightedSignals.length}건)`
  );
  if (highlightedSignals.length === 0) {
    lines.push("- 수집된 시그널이 아직 없습니다.");
  } else {
    for (const sig of highlightedSignals) {
      lines.push(`- **[${sig.sourceName}]** ${sig.titleKo}`);
      lines.push(`  - ${sig.summaryKo}`);
      lines.push(`  - 원문: ${sig.url}`);
    }
  }
  lines.push("");

  // 3. Prediction Markets
  if (params.predictionMarkets.length > 0) {
    lines.push("## 4. 예측 시장 합의 확률 (Polymarket)");
    for (const m of params.predictionMarkets.slice(0, 3)) {
      lines.push(`- ${m.titleKo}: **${m.yesProbabilityPercent}%**`);
    }
    lines.push("");
  }

  // 4. Historical Trend Snapshot (when >= 2 local ledger snapshots exist)
  if (params.historyLedger && params.historyLedger.length >= 2) {
    const first = params.historyLedger[0]!;
    const latest = params.historyLedger[params.historyLedger.length - 1]!;
    const pricePart =
      first.medianBlendedPrice !== null && latest.medianBlendedPrice !== null
        ? `중앙 추론 단가 $${first.medianBlendedPrice.toFixed(2)} → $${latest.medianBlendedPrice.toFixed(2)}/1M`
        : `추적 모델 ${latest.liveModelsCount}종 (오픈웨이트 ${latest.openWeightCount}종)`;
    lines.push(`## 5. 관측 추세 스냅샷 (누적 ${params.historyLedger.length}회)`);
    lines.push(`- ${pricePart}`);
    lines.push(
      `- arXiv 에이전트·추론 논문 비중: ${first.reasoningPaperRatioPercent}% → ${latest.reasoningPaperRatioPercent}%`
    );
    lines.push("");
  }

  // 5. Saved Highlights
  if (params.savedSignals.length > 0 || params.savedSocial.length > 0) {
    lines.push(
      `## 내 저장함 발췌 (시그널 ${params.savedSignals.length}건 · 소셜 ${params.savedSocial.length}건)`
    );
    for (const s of params.savedSignals.slice(0, 3)) {
      const tagStr = s.tags?.length ? ` [${s.tags.map((t) => `#${t}`).join(" ")}]` : "";
      lines.push(`- [${s.sourceName}] ${s.titleKo}${tagStr} (${s.url})`);
      if (s.note) lines.push(`  - 메모: ${s.note}`);
    }
    for (const p of params.savedSocial.slice(0, 3)) {
      const tagStr = p.tags?.length ? ` [${p.tags.map((t) => `#${t}`).join(" ")}]` : "";
      lines.push(
        `- [${p.authorName} · ${p.sourceLabel}] ${p.summaryKo.slice(0, 90)}${tagStr} (${p.url})`
      );
      if (p.note) lines.push(`  - 메모: ${p.note}`);
    }
    lines.push("");
  }

  lines.push("---");
  lines.push("Generated by ATRC Observatory");
  return lines.join("\n");
}

// ---------- JSON Backup Export / Import ----------

export function buildAtrcBackupPayload(): AtrcBackupPayload {
  return {
    schema: "atrc-backup-v1",
    exportedAtIso: new Date().toISOString(),
    savedSignals: readSavedSignals(),
    savedSocial: readSavedSocialPosts(),
    savedModels: readSavedModels(),
    watchlistKeywords: readWatchlistKeywords(),
    customFeeds: readCustomFeeds(),
    myForecast: readMyForecast(),
    notificationPrefs: readNotificationPrefs(),
    historyLedger: readHistoryLedger(),
  };
}

export function parseAtrcBackupJson(rawText: string): {
  ok: boolean;
  payload?: AtrcBackupPayload;
  error?: string;
} {
  try {
    const obj = JSON.parse(rawText) as Partial<AtrcBackupPayload>;
    if (!obj || typeof obj !== "object" || obj.schema !== "atrc-backup-v1") {
      return {
        ok: false,
        error: "ATRC 백업 파일 형식(atrc-backup-v1)이 아닙니다.",
      };
    }

    const savedSignals = Array.isArray(obj.savedSignals)
      ? obj.savedSignals
          .filter(
            (s): s is SavedSignalSnapshot =>
              typeof s?.id === "string" && typeof s?.url === "string"
          )
          .slice(0, 120)
          .map((s) => ({
            ...s,
            note: sanitizeResearchNote(s.note),
            tags: sanitizeResearchTags(s.tags),
          }))
      : [];

    const savedSocial = Array.isArray(obj.savedSocial)
      ? obj.savedSocial
          .filter(
            (p): p is SavedSocialSnapshot =>
              typeof p?.id === "string" && typeof p?.url === "string"
          )
          .slice(0, 120)
          .map((p) => ({
            ...p,
            note: sanitizeResearchNote(p.note),
            tags: sanitizeResearchTags(p.tags),
          }))
      : [];

    const savedModels = Array.isArray(obj.savedModels)
      ? obj.savedModels
          .filter((m): m is SavedModelSnapshot => typeof m?.id === "string")
          .slice(0, 60)
          .map((m) => ({
            ...m,
            note: sanitizeResearchNote(m.note),
            tags: sanitizeResearchTags(m.tags),
          }))
      : [];

    const watchlistKeywords = Array.isArray(obj.watchlistKeywords)
      ? obj.watchlistKeywords
          .filter((k): k is string => typeof k === "string" && k.trim().length >= 2)
          .slice(0, 20)
      : DEFAULT_WATCHLIST_KEYWORDS;

    const customFeeds = Array.isArray(obj.customFeeds)
      ? obj.customFeeds
          .filter(
            (f): f is CustomFeedSource =>
              typeof f?.id === "string" &&
              typeof f?.value === "string" &&
              ["bluesky", "rss", "x"].includes(f?.kind)
          )
          .slice(0, MAX_CUSTOM_FEEDS)
      : [];

    const myForecast: MyForecastState = {};
    if (isValidYearMonth(obj.myForecast?.seedRsi))
      myForecast.seedRsi = obj.myForecast.seedRsi;
    if (isValidYearMonth(obj.myForecast?.agi)) myForecast.agi = obj.myForecast.agi;
    if (isValidYearMonth(obj.myForecast?.rsi)) myForecast.rsi = obj.myForecast.rsi;
    if (isValidYearMonth(obj.myForecast?.asi)) myForecast.asi = obj.myForecast.asi;
    if (typeof obj.myForecast?.note === "string") {
      myForecast.note = obj.myForecast.note.trim().slice(0, 120);
    }

    const notificationPrefs: NotificationPrefs = {
      enabled: Boolean(obj.notificationPrefs?.enabled),
      notifiedIds: Array.isArray(obj.notificationPrefs?.notifiedIds)
        ? obj.notificationPrefs.notifiedIds
            .filter((x): x is string => typeof x === "string")
            .slice(0, 200)
        : [],
    };

    const historyLedger = Array.isArray(obj.historyLedger)
      ? obj.historyLedger
          .map(sanitizeHistoryEntry)
          .filter((e): e is TelemetryHistoryEntry => e !== null)
          .slice(-MAX_HISTORY_ENTRIES)
      : undefined;

    return {
      ok: true,
      payload: {
        schema: "atrc-backup-v1",
        exportedAtIso:
          typeof obj.exportedAtIso === "string"
            ? obj.exportedAtIso
            : new Date().toISOString(),
        savedSignals,
        savedSocial,
        savedModels,
        watchlistKeywords,
        customFeeds,
        myForecast,
        notificationPrefs,
        ...(historyLedger ? { historyLedger } : {}),
      },
    };
  } catch {
    return {
      ok: false,
      error: "JSON 파일 구문을 해석할 수 없습니다. 올바른 백업 파일인지 확인해 주세요.",
    };
  }
}

export function restoreAtrcBackupPayload(payload: AtrcBackupPayload): void {
  writeJson(KEYS.savedSignals, payload.savedSignals);
  writeJson(
    LEGACY_BOOKMARKS_KEY,
    payload.savedSignals.map((s) => s.id)
  );
  writeJson(KEYS.savedSocial, payload.savedSocial);
  writeJson(KEYS.savedModels, payload.savedModels);
  writeJson(LEGACY_WATCHLIST_KEY, payload.watchlistKeywords);
  writeJson(KEYS.customFeeds, payload.customFeeds);
  writeJson(KEYS.myForecast, payload.myForecast);
  writeJson(KEYS.notificationPrefs, payload.notificationPrefs);
  if (Array.isArray(payload.historyLedger)) {
    writeJson(KEYS.historyLedger, payload.historyLedger.slice(-MAX_HISTORY_ENTRIES));
  }
  emitStoreChange();
}

// ---------- OPML 2.0 RSS Subscription Export ----------

const OFFICIAL_RSS_FEEDS: Array<{ title: string; xmlUrl: string; htmlUrl: string }> = [
  {
    title: "ATRC Observatory RSS Feed",
    xmlUrl: "https://atrc.hyeona3.com/feed.xml",
    htmlUrl: "https://atrc.hyeona3.com",
  },
  {
    title: "OpenAI News",
    xmlUrl: "https://openai.com/news/rss.xml",
    htmlUrl: "https://openai.com/news",
  },
  {
    title: "Google DeepMind Blog",
    xmlUrl: "https://deepmind.google/blog/rss.xml",
    htmlUrl: "https://deepmind.google/blog",
  },
  {
    title: "Hugging Face Blog",
    xmlUrl: "https://huggingface.co/blog/feed.xml",
    htmlUrl: "https://huggingface.co/blog",
  },
  {
    title: "METR Research Blog",
    xmlUrl: "https://metr.org/blog/rss.xml",
    htmlUrl: "https://metr.org/blog",
  },
  {
    title: "arXiv cs.AI",
    xmlUrl: "https://rss.arxiv.org/rss/cs.AI",
    htmlUrl: "https://arxiv.org/list/cs.AI/recent",
  },
  {
    title: "arXiv cs.LG",
    xmlUrl: "https://rss.arxiv.org/rss/cs.LG",
    htmlUrl: "https://arxiv.org/list/cs.LG/recent",
  },
];

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function generateAtrcOpmlXml(customFeeds: CustomFeedSource[] = []): {
  xml: string;
  totalFeeds: number;
} {
  const created = new Date().toUTCString();
  const researcherFeeds = INFLUENCER_ACCOUNTS.filter(
    (a): a is typeof a & { rssFeedUrl: string } =>
      typeof a.rssFeedUrl === "string" && a.rssFeedUrl.startsWith("https://")
  );
  const customRssFeeds = customFeeds.filter(
    (f) => f.kind === "rss" && f.value.startsWith("https://")
  );

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<opml version="2.0">`,
    `  <head>`,
    `    <title>ATRC AI Observatory RSS Subscriptions</title>`,
    `    <dateCreated>${escapeXmlAttr(created)}</dateCreated>`,
    `  </head>`,
    `  <body>`,
    `    <outline text="ATRC 공식 연구소 · 평가 피드" title="ATRC 공식 연구소 · 평가 피드">`,
  ];

  for (const feed of OFFICIAL_RSS_FEEDS) {
    lines.push(
      `      <outline type="rss" text="${escapeXmlAttr(feed.title)}" title="${escapeXmlAttr(feed.title)}" xmlUrl="${escapeXmlAttr(feed.xmlUrl)}" htmlUrl="${escapeXmlAttr(feed.htmlUrl)}" />`
    );
  }
  lines.push(`    </outline>`);

  if (researcherFeeds.length > 0) {
    lines.push(
      `    <outline text="검증 AI 연구자 · 빌더 피드 (S~D)" title="검증 AI 연구자 · 빌더 피드 (S~D)">`
    );
    for (const acc of researcherFeeds) {
      const label = `[${acc.tier}] ${acc.displayName} (${acc.affiliation})`;
      lines.push(
        `      <outline type="rss" text="${escapeXmlAttr(label)}" title="${escapeXmlAttr(label)}" xmlUrl="${escapeXmlAttr(acc.rssFeedUrl)}" />`
      );
    }
    lines.push(`    </outline>`);
  }

  if (customRssFeeds.length > 0) {
    lines.push(
      `    <outline text="내 커스텀 RSS 피드" title="내 커스텀 RSS 피드">`
    );
    for (const feed of customRssFeeds) {
      lines.push(
        `      <outline type="rss" text="${escapeXmlAttr(feed.label)}" title="${escapeXmlAttr(feed.label)}" xmlUrl="${escapeXmlAttr(feed.value)}" />`
      );
    }
    lines.push(`    </outline>`);
  }

  lines.push(`  </body>`);
  lines.push(`</opml>`);

  return {
    xml: lines.join("\n"),
    totalFeeds:
      OFFICIAL_RSS_FEEDS.length +
      researcherFeeds.length +
      customRssFeeds.length,
  };
}


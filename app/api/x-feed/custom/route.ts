import { NextResponse } from "next/server";
import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import type { InfluencerTier } from "@/lib/data/eventHorizonData";
import { summarizeTextServerSide } from "@/lib/server/liveIntel";
import {
  BoundedTtlCache,
  validateCustomSourceValue,
} from "@/lib/server/xFeedCache";
import type { XTimelineItem } from "@/app/api/x-feed/route";

interface CustomSourceRequest {
  id?: string;
  kind?: "bluesky" | "rss" | "x";
  value?: string;
  label?: string;
  tier?: InfluencerTier;
}

interface BlueskyFeedItem {
  reason?: { $type?: string };
  post?: {
    uri?: string;
    likeCount?: number;
    repostCount?: number;
    replyCount?: number;
    record?: {
      text?: string;
      createdAt?: string;
    };
  };
}

interface SyndicationTweetObj {
  id_str?: string;
  id?: string | number;
  full_text?: string;
  text?: string;
  created_at?: string;
  favorite_count?: number;
  retweet_count?: number;
  reply_count?: number;
  retweeted_status_result?: unknown;
  retweeted_status?: unknown;
}

const VALID_TIERS = new Set<InfluencerTier>(["S", "A", "B", "C", "D"]);
const MAX_SOURCES = 10;
const MAX_BODY_BYTES = 250_000;
const MAX_CUSTOM_FEED_CACHE_ENTRIES = 200;
const CUSTOM_FEED_CACHE_TTL_MS = 8 * 60 * 1000;

const customFeedCache = new BoundedTtlCache<XTimelineItem[]>(
  MAX_CUSTOM_FEED_CACHE_ENTRIES
);
const customSummaryCache = new Map<
  string,
  { summaryKo: string; engine: string }
>();

function isPrivateOrDisallowedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / AWS-GCP metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark range
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrDisallowedIp(address: string): boolean {
  const ipVersion = net.isIP(address);
  if (ipVersion === 4) {
    return isPrivateOrDisallowedIpv4(address);
  }
  if (ipVersion === 6) {
    const lower = address.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(lower)) return true; // link-local fe80::/10
    if (lower.startsWith("::ffff:")) {
      const mapped = lower.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrDisallowedIpv4(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("유효하지 않은 URL입니다.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("보안을 위해 HTTPS URL만 허용됩니다.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("인증 정보가 포함된 URL은 허용되지 않습니다.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("표준 HTTPS(443) 포트만 허용됩니다.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    net.isIP(host) !== 0
  ) {
    throw new Error("공인 도메인 주소만 허용됩니다.");
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error("도메인 DNS 조회에 실패했습니다.");
  }
  for (const rec of resolved) {
    if (isPrivateOrDisallowedIp(rec.address)) {
      throw new Error("내부 네트워크 또는 비공개 IP 주소는 차단됩니다.");
    }
  }

  return parsed;
}

async function safeFetchText(rawUrl: string, accept: string): Promise<string> {
  let currentUrl = (await assertSafePublicHttpsUrl(rawUrl)).toString();

  for (let hop = 0; hop <= 2; hop += 1) {
    const res = await fetch(currentUrl, {
      headers: {
        Accept: accept,
        "User-Agent": "ATRCObservatory/1.0 (+https://atrc.vercel.app)",
      },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === 2) {
        throw new Error("리다이렉트 한도를 초과했습니다.");
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = (await assertSafePublicHttpsUrl(nextUrl)).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const text = await res.text();
    return text.slice(0, MAX_BODY_BYTES);
  }

  throw new Error("응답을 가져오지 못했습니다.");
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&#8217;|&#x2019;/g, "'")
    .replace(/&#8220;|&#8221;|&#x201C;|&#x201D;/g, '"')
    .replace(/&#8211;|&#8212;/g, "–")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function summarizeCustomText(
  authorName: string,
  text: string
): Promise<{ summaryKo: string; engine: string }> {
  const cleaned = text.replace(/https?:\/\/t\.co\/\S+/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return {
      summaryKo: "첨부 미디어 또는 외부 링크 중심 게시물입니다.",
      engine: "원문 표시",
    };
  }
  const key = crypto
    .createHash("sha256")
    .update(`${authorName}::${cleaned.slice(0, 360)}`)
    .digest("hex")
    .slice(0, 20);
  const hit = customSummaryCache.get(key);
  if (hit) return hit;

  const res = await summarizeTextServerSide(authorName, cleaned.slice(0, 460));
  const out = { summaryKo: res.summaryKo, engine: res.engine };
  if (customSummaryCache.size > 250) {
    const first = customSummaryCache.keys().next().value;
    if (first) customSummaryCache.delete(first);
  }
  customSummaryCache.set(key, out);
  return out;
}

async function fetchCustomBluesky(
  sourceId: string,
  actor: string,
  label: string,
  tier: InfluencerTier
): Promise<XTimelineItem[]> {
  if (!/^[a-z0-9][a-z0-9.-]{1,118}[a-z0-9]$/i.test(actor) || !actor.includes(".")) {
    throw new Error("올바른 Bluesky 핸들이 아닙니다.");
  }

  const endpoint = `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(
    actor
  )}&limit=5&filter=posts_no_replies`;
  const res = await fetch(endpoint, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) throw new Error(`Bluesky HTTP ${res.status}`);

  const json = (await res.json().catch(() => null)) as {
    feed?: BlueskyFeedItem[];
  } | null;
  const items = json?.feed ?? [];
  const picked: Array<{
    id: string;
    text: string;
    createdAtIso: string;
    url: string;
    metrics: { likeCount: number; retweetCount: number; replyCount: number };
  }> = [];

  for (const entry of items) {
    if (entry.reason?.$type?.includes("reasonRepost")) continue;
    const post = entry.post;
    const text = post?.record?.text?.trim();
    const uri = post?.uri;
    if (!text || !uri) continue;
    const rkey = uri.split("/").pop();
    if (!rkey) continue;
    const parsedMs = post.record?.createdAt ? Date.parse(post.record.createdAt) : NaN;
    const createdAtIso = Number.isFinite(parsedMs)
      ? new Date(parsedMs).toISOString()
      : new Date().toISOString();

    picked.push({
      id: `custom-bsky-${sourceId}-${rkey}`,
      text,
      createdAtIso,
      url: `https://bsky.app/profile/${actor}/post/${rkey}`,
      metrics: {
        likeCount: Number(post.likeCount ?? 0) || 0,
        retweetCount: Number(post.repostCount ?? 0) || 0,
        replyCount: Number(post.replyCount ?? 0) || 0,
      },
    });
    if (picked.length >= 3) break;
  }

  return Promise.all(
    picked.map(async (p) => {
      const sum = await summarizeCustomText(label, p.text);
      return {
        id: p.id,
        authorName: label,
        handle: `@${actor}`,
        tier,
        affiliation: "내 커스텀 피드",
        hitRate: 85,
        isHypeWarning: false,
        createdAtIso: p.createdAtIso,
        textOriginal: p.text,
        summaryKo: sum.summaryKo,
        summarizedBy: sum.engine,
        url: p.url,
        sourceChannel: "bluesky",
        sourceLabel: "커스텀 · Bluesky",
        isCustom: true,
        metrics: p.metrics,
      } satisfies XTimelineItem;
    })
  );
}

async function fetchCustomXSyndication(
  sourceId: string,
  handleRaw: string,
  label: string,
  tier: InfluencerTier
): Promise<XTimelineItem[]> {
  const cleanHandle = handleRaw.replace(/^@/, "").trim();
  if (!/^[a-z0-9_]{1,15}$/i.test(cleanHandle)) {
    throw new Error("올바른 X 핸들이 아닙니다.");
  }

  const endpoint = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(
    cleanHandle
  )}`;
  const res = await fetch(endpoint, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(4500),
  });
  if (res.status === 429) throw new Error("X 공개 피드 일시 제한(429)");
  if (!res.ok) throw new Error(`X 공개 피드 HTTP ${res.status}`);

  const html = await res.text();
  const nextDataMatch = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/i
  );
  if (!nextDataMatch?.[1]) return [];

  let parsed: {
    props?: {
      pageProps?: {
        timeline?: {
          entries?: Array<{
            type?: string;
            content?: { tweet?: SyndicationTweetObj };
          }>;
        };
      };
    };
  };
  try {
    parsed = JSON.parse(nextDataMatch[1]) as typeof parsed;
  } catch {
    return [];
  }

  const entries = parsed.props?.pageProps?.timeline?.entries ?? [];
  const rawList: Array<{
    id: string;
    text: string;
    createdAtMs: number;
    url: string;
    metrics: { likeCount: number; retweetCount: number; replyCount: number };
  }> = [];

  for (const entry of entries) {
    if (entry.type && entry.type !== "tweet") continue;
    const tw = entry.content?.tweet;
    if (!tw || tw.retweeted_status || tw.retweeted_status_result) continue;
    const idStr = String(tw.id_str ?? tw.id ?? "").trim();
    const text = (tw.full_text ?? tw.text ?? "").trim();
    if (!idStr || !text || /^RT\s+@/i.test(text)) continue;
    const parsedMs = tw.created_at ? Date.parse(tw.created_at) : NaN;
    rawList.push({
      id: `custom-xsyn-${sourceId}-${idStr}`,
      text,
      createdAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
      url: `https://x.com/${cleanHandle}/status/${idStr}`,
      metrics: {
        likeCount: Number(tw.favorite_count ?? 0) || 0,
        retweetCount: Number(tw.retweet_count ?? 0) || 0,
        replyCount: Number(tw.reply_count ?? 0) || 0,
      },
    });
  }

  rawList.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return Promise.all(
    rawList.slice(0, 3).map(async (item) => {
      const sum = await summarizeCustomText(label, item.text);
      return {
        id: item.id,
        authorName: label,
        handle: `@${cleanHandle}`,
        tier,
        affiliation: "내 커스텀 피드",
        hitRate: 85,
        isHypeWarning: false,
        createdAtIso: new Date(item.createdAtMs).toISOString(),
        textOriginal: item.text,
        summaryKo: sum.summaryKo,
        summarizedBy: sum.engine,
        url: item.url,
        sourceChannel: "x-syndication",
        sourceLabel: "커스텀 · X 공개",
        isCustom: true,
        metrics: item.metrics,
      } satisfies XTimelineItem;
    })
  );
}

async function fetchCustomRss(
  sourceId: string,
  rawUrl: string,
  label: string,
  tier: InfluencerTier
): Promise<XTimelineItem[]> {
  const xml = await safeFetchText(
    rawUrl,
    "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8"
  );

  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const blockRx = isAtom
    ? /<entry[\s\S]*?<\/entry>/gi
    : /<item[\s\S]*?<\/item>/gi;

  const hostname = new URL(rawUrl).hostname.replace(/^www\./, "");
  const picked: Array<{
    id: string;
    title: string;
    textOriginal: string;
    createdAtIso: string;
    url: string;
  }> = [];

  let match: RegExpExecArray | null;
  while (picked.length < 3 && (match = blockRx.exec(xml)) !== null) {
    const block = match[0];
    const titleRaw = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    let link = "";
    if (isAtom) {
      link =
        block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1] ??
        block.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["']/i)?.[1] ??
        block.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] ??
        "";
    } else {
      link =
        block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ??
        block.match(/<guid[^>]*>(https?:\/\/[^<]+)<\/guid>/i)?.[1] ??
        "";
    }
    const descRaw =
      block.match(/<description[^>]*>([\s\S]{0,2000})<\/description>/i)?.[1] ??
      block.match(/<summary[^>]*>([\s\S]{0,2000})<\/summary>/i)?.[1] ??
      block.match(/<content[^>]*>([\s\S]{0,2000})[\s\S]*?<\/content>/i)?.[1] ??
      "";
    const dateRaw =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ??
      block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)?.[1] ??
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ??
      block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i)?.[1] ??
      "";

    const title = decodeHtmlEntities(titleRaw);
    const url = decodeHtmlEntities(link).trim();
    const excerpt = decodeHtmlEntities(descRaw).slice(0, 360);
    if (!title || !url || !/^https?:\/\//i.test(url)) continue;

    const parsedMs = dateRaw ? Date.parse(decodeHtmlEntities(dateRaw)) : NaN;
    const createdAtIso = Number.isFinite(parsedMs)
      ? new Date(parsedMs).toISOString()
      : new Date().toISOString();

    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 10);
    picked.push({
      id: `custom-rss-${sourceId}-${hash}`,
      title,
      textOriginal:
        excerpt && excerpt.toLowerCase() !== title.toLowerCase()
          ? `${title} — ${excerpt}`
          : title,
      createdAtIso,
      url,
    });
  }

  return Promise.all(
    picked.map(async (item) => {
      const sum = await summarizeCustomText(label, item.textOriginal);
      return {
        id: item.id,
        authorName: label,
        handle: hostname,
        tier,
        affiliation: "내 커스텀 피드",
        hitRate: 85,
        isHypeWarning: false,
        createdAtIso: item.createdAtIso,
        titleOriginal: item.title,
        textOriginal: item.textOriginal,
        summaryKo: sum.summaryKo,
        summarizedBy: sum.engine,
        url: item.url,
        sourceChannel: "rss",
        sourceLabel: "커스텀 · 블로그",
        isCustom: true,
        metrics: { likeCount: 0, retweetCount: 0, replyCount: 0 },
      } satisfies XTimelineItem;
    })
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      sources?: CustomSourceRequest[];
      forceRefresh?: boolean;
    };
    const rawSources = Array.isArray(body.sources)
      ? body.sources.slice(0, MAX_SOURCES)
      : [];
    const forceRefresh = Boolean(body.forceRefresh);

    if (rawSources.length === 0) {
      return NextResponse.json(
        { ok: true, tweets: [] as XTimelineItem[], errors: [] },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const now = Date.now();
    const errors: Array<{ id: string; reason: string }> = [];

    const results = await Promise.all(
      rawSources.map(async (src, idx) => {
        const id =
          typeof src.id === "string" && src.id.trim()
            ? src.id.trim().slice(0, 40)
            : `s-${idx}`;
        const kind = src.kind;
        const valueCheck = validateCustomSourceValue(src.value);
        const tier: InfluencerTier =
          src.tier && VALID_TIERS.has(src.tier) ? src.tier : "C";

        if (!kind || !["bluesky", "rss", "x"].includes(kind)) {
          errors.push({ id, reason: "잘못된 소스 형식" });
          return [] as XTimelineItem[];
        }
        if (!valueCheck.ok) {
          errors.push({ id, reason: valueCheck.reason });
          return [] as XTimelineItem[];
        }
        const value = valueCheck.value;
        const label =
          typeof src.label === "string" && src.label.trim()
            ? src.label.trim().slice(0, 60)
            : value.slice(0, 60);

        const cacheKey = `${kind}:${value.toLowerCase()}:${tier}`;
        const cached = customFeedCache.get(cacheKey, now);
        if (!forceRefresh && cached) {
          return cached;
        }

        try {
          let items: XTimelineItem[] = [];
          if (kind === "bluesky") {
            items = await fetchCustomBluesky(id, value, label, tier);
          } else if (kind === "rss") {
            items = await fetchCustomRss(id, value, label, tier);
          } else {
            items = await fetchCustomXSyndication(id, value, label, tier);
          }
          customFeedCache.set(cacheKey, items, CUSTOM_FEED_CACHE_TTL_MS);
          return items;
        } catch (err) {
          const reason =
            err instanceof Error ? err.message : "수집 중 오류 발생";
          errors.push({ id, reason });
          return cached ?? [];
        }
      })
    );

    const flattened = results.flat();
    flattened.sort(
      (a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso)
    );

    return NextResponse.json(
      { ok: true, tweets: flattened.slice(0, 24), errors },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "커스텀 피드 요청을 해석하지 못했습니다.", tweets: [], errors: [] },
      { status: 400 }
    );
  }
}

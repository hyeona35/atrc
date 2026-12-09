"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  XFeedApiResponse,
  XFeedMode,
  XFeedSourceChannel,
  XTimelineItem,
} from "@/app/api/x-feed/route";
import {
  BASELINE_ANCHOR_MS,
  INFLUENCER_ACCOUNTS,
  TIER_METHODOLOGY,
} from "@/lib/data/eventHorizonData";
import {
  readCachedLocalSummaries,
  summarizeWithBestEngine,
} from "@/lib/ai/onDeviceLlm";
import { Button, EmptyState, Switch, TextField } from "@/components/ui";
import {
  IconArrowPath,
  IconBookmark,
  IconCheckCircle,
  IconChevronDown,
  IconClipboard,
  IconDownload,
  IconExternalLink,
  IconLock,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconTrash,
} from "@/components/ui/icons";
import { useModal, useToast } from "@/context/OverlayContext";
import { triggerHaptic } from "@/lib/haptics";
import {
  ATRC_STORE_EVENT,
  MAX_CUSTOM_FEEDS,
  addCustomFeed,
  readCustomFeeds,
  readSavedSocialPosts,
  removeCustomFeed,
  restoreCustomFeed,
  toggleSavedSocialPost,
  type CustomFeedKind,
  type CustomFeedSource,
} from "@/lib/storage/atrcStore";
import { buildAtrcOpmlXml } from "@/lib/storage/opmlExport";

type TierFilter = "all" | "S" | "A" | "B" | "C" | "D";
type ChannelFilter = "all" | "x" | "bluesky" | "rss" | "custom";

function formatRelativeTime(iso: string, nowMs: number): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "방금 전";
  const diffMin = Math.max(1, Math.floor((nowMs - parsed) / 60000));
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}시간 전`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}일 전`;
}

function isXChannel(ch: XFeedSourceChannel): boolean {
  return ch === "x-api" || ch === "x-syndication" || ch === "twitterapi-io";
}

function getExternalOpenLabel(ch: XFeedSourceChannel): string {
  if (isXChannel(ch)) return "X에서 열기";
  if (ch === "bluesky") return "Bluesky에서 열기";
  return "원문 열기";
}

export interface PersonalXFeedSectionProps {
  initialSearchQuery?: string;
}

export function PersonalXFeedSection({
  initialSearchQuery,
}: PersonalXFeedSectionProps = {}) {
  const [nowMs, setNowMs] = useState<number>(BASELINE_ANCHOR_MS);
  const [tokenInput, setTokenInput] = useState<string>("");
  const [configured, setConfigured] = useState<boolean>(false);
  const [maskedToken, setMaskedToken] = useState<string | null>(null);
  const [feedMode, setFeedMode] = useState<XFeedMode>("open-hybrid");
  const [activeChannels, setActiveChannels] = useState<string[]>([]);
  const [tweets, setTweets] = useState<XTimelineItem[]>([]);
  const [customTweets, setCustomTweets] = useState<XTimelineItem[]>([]);
  const [customFeeds, setCustomFeeds] = useState<CustomFeedSource[]>([]);
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});
  const [savedSocialIds, setSavedSocialIds] = useState<string[]>([]);
  const [apiNotice, setApiNotice] = useState<string | undefined>(undefined);
  const [updatedAtIso, setUpdatedAtIso] = useState<string | undefined>(
    undefined
  );

  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");
  const [excludeHype, setExcludeHype] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showMobileSearch, setShowMobileSearch] = useState<boolean>(false);

  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(true);
  const [isLoadingCustom, setIsLoadingCustom] = useState<boolean>(false);
  const [isSavingKey, setIsSavingKey] = useState<boolean>(false);
  const [showKeyPanel, setShowKeyPanel] = useState<boolean>(false);
  const [showCustomPanel, setShowCustomPanel] = useState<boolean>(false);
  const [customKind, setCustomKind] = useState<CustomFeedKind>("bluesky");
  const [customValue, setCustomValue] = useState<string>("");
  const [customLabel, setCustomLabel] = useState<string>("");
  const [showSetupGuide, setShowSetupGuide] = useState<boolean>(false);
  const [expandedTweetId, setExpandedTweetId] = useState<string | null>(null);
  const [resummarizingId, setResummarizingId] = useState<string | null>(null);
  const [showTierMethodology, setShowTierMethodology] = useState<boolean>(false);

  const { openAlertDialog } = useModal();
  const { showToast } = useToast();

  useEffect(() => {
    if (!initialSearchQuery) return;
    const t = window.setTimeout(() => {
      setTierFilter("all");
      setChannelFilter("all");
      setSearchQuery(initialSearchQuery);
      setShowMobileSearch(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, [initialSearchQuery]);

  useEffect(() => {
    const syncStore = () => {
      setNowMs(Date.now());
      setCustomFeeds(readCustomFeeds());
      setSavedSocialIds(readSavedSocialPosts().map((p) => p.id));
    };
    const timer = window.setTimeout(syncStore, 0);
    window.addEventListener(ATRC_STORE_EVENT, syncStore);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(ATRC_STORE_EVENT, syncStore);
    };
  }, [tweets, customTweets]);

  const requestCustomFeedData = useCallback(
    async (sources: CustomFeedSource[], forceRefresh = false) => {
      if (sources.length === 0) {
        return {
          tweets: [] as XTimelineItem[],
          errors: {} as Record<string, string>,
        };
      }
      const res = await fetch("/api/x-feed/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sources, forceRefresh }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        ok?: boolean;
        tweets?: XTimelineItem[];
        errors?: Array<{ id: string; reason: string }>;
      };
      const localCache = readCachedLocalSummaries();
      const merged = (json.tweets ?? []).map((tw) => {
        const hit = localCache[`x-${tw.id}`];
        return hit
          ? { ...tw, summaryKo: hit.summaryKo, summarizedBy: hit.engine }
          : tw;
      });
      const errMap: Record<string, string> = {};
      for (const err of json.errors ?? []) {
        errMap[err.id] = err.reason;
      }
      return { tweets: merged, errors: errMap };
    },
    []
  );

  const fetchCustomFeedData = useCallback(
    async (sources: CustomFeedSource[], forceRefresh = false) => {
      if (sources.length === 0) {
        setCustomTweets([]);
        setCustomErrors({});
        return;
      }
      setIsLoadingCustom(true);
      try {
        const result = await requestCustomFeedData(sources, forceRefresh);
        if (result) {
          setCustomTweets(result.tweets);
          setCustomErrors(result.errors);
        }
      } finally {
        setIsLoadingCustom(false);
      }
    },
    [requestCustomFeedData]
  );

  const fetchFeedData = useCallback(
    async (selectedTier: TierFilter, forceRefresh = false) => {
      const qs = new URLSearchParams({
        tier: selectedTier,
        ...(forceRefresh ? { refresh: "1" } : {}),
      });
      const res = await fetch(`/api/x-feed?${qs.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as XFeedApiResponse;
      const localCache = readCachedLocalSummaries();
      const merged = (data.tweets ?? []).map((tw) => {
        const hit = localCache[`x-${tw.id}`];
        return hit
          ? { ...tw, summaryKo: hit.summaryKo, summarizedBy: hit.engine }
          : tw;
      });
      return { data, merged };
    },
    []
  );

  const applyFeedResponse = useCallback(
    (data: XFeedApiResponse, merged: XTimelineItem[]) => {
      setConfigured(data.configured);
      setMaskedToken(data.maskedToken);
      setFeedMode(data.feedMode ?? "open-hybrid");
      setActiveChannels(data.activeChannels ?? []);
      setTweets(merged);
      setApiNotice(data.apiNotice);
      setUpdatedAtIso(data.updatedAtIso);
    },
    []
  );

  const loadXFeed = useCallback(
    async (selectedTier: TierFilter, forceRefresh = false) => {
      setIsLoadingFeed(true);
      try {
        const storedCustom = readCustomFeeds();
        const [result] = await Promise.all([
          fetchFeedData(selectedTier, forceRefresh),
          fetchCustomFeedData(storedCustom, forceRefresh),
        ]);
        if (!result) return;
        const { data, merged } = result;
        applyFeedResponse(data, merged);

        if (forceRefresh && !data.errorCode) {
          showToast({
            title: "인물 소셜 피드 동기화 완료",
            description: `${merged.length}건의 최신 포스트를 불러왔습니다.`,
            variant: "success",
          });
        }
      } finally {
        setIsLoadingFeed(false);
      }
    },
    [applyFeedResponse, fetchCustomFeedData, fetchFeedData, showToast]
  );

  useEffect(() => {
    let cancelled = false;
    const storedCustom = readCustomFeeds();
    if (storedCustom.length > 0) {
      requestCustomFeedData(storedCustom, false).then((res) => {
        if (cancelled || !res) return;
        setCustomTweets(res.tweets);
        setCustomErrors(res.errors);
      });
    }
    fetchFeedData("all", false)
      .then((result) => {
        if (cancelled || !result) return;
        applyFeedResponse(result.data, result.merged);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingFeed(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applyFeedResponse, fetchFeedData, requestCustomFeedData]);

  const handleAddCustomSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customValue.trim()) return;
    triggerHaptic("selection");
    const res = addCustomFeed({
      kind: customKind,
      value: customValue,
      label: customLabel,
      tier: "C",
    });
    if (!res.ok) {
      showToast({
        title: "피드 형식 확인 필요",
        description: res.error ?? "올바른 핸들 또는 HTTPS RSS 주소를 입력해 주세요.",
        variant: "warning",
      });
      return;
    }
    setCustomValue("");
    setCustomLabel("");
    setCustomFeeds(res.feeds);
    showToast({
      title: "커스텀 피드 추가됨",
      description: "서버에서 최신 포스트를 수집·요약해 타임라인에 합칩니다.",
      variant: "success",
    });
    await fetchCustomFeedData(res.feeds, true);
  };

  const handleRemoveCustomSource = async (id: string) => {
    triggerHaptic("light");
    const removed = customFeeds.find((f) => f.id === id);
    const next = removeCustomFeed(id);
    setCustomFeeds(next);
    if (next.length === 0 && channelFilter === "custom") {
      setChannelFilter("all");
    }
    if (removed) {
      showToast({
        title: "커스텀 피드 삭제됨",
        description: `${removed.label} (${removed.value})`,
        variant: "info",
        undoLabel: "실행 취소",
        onUndo: () => {
          const restored = restoreCustomFeed(removed);
          setCustomFeeds(restored);
          void fetchCustomFeedData(restored, false);
        },
      });
    }
    await fetchCustomFeedData(next, false);
  };

  const handleToggleBookmarkPost = (item: XTimelineItem) => {
    triggerHaptic("selection");
    const savedNow = toggleSavedSocialPost({
      id: item.id,
      authorName: item.authorName,
      handle: item.handle,
      tier: item.tier,
      sourceLabel: item.sourceLabel,
      summaryKo: item.summaryKo,
      url: item.url,
      createdAtIso: item.createdAtIso,
    });
    setSavedSocialIds(readSavedSocialPosts().map((p) => p.id));
    showToast({
      title: savedNow ? "통합 저장함에 보관됨" : "저장함에서 제거됨",
      description: savedNow
        ? "전체보기 > 통합 저장함에서 언제든 다시 확인할 수 있습니다."
        : "포스트 북마크를 해제했습니다.",
      variant: "info",
    });
  };

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setIsSavingKey(true);
    try {
      const res = await fetch("/api/x-feed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bearerToken: tokenInput }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        maskedToken?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        showToast({
          title: "토큰 형식 확인 필요",
          description:
            json.error ?? "유효한 Bearer Token 문자열을 입력해 주세요.",
          variant: "warning",
        });
        return;
      }

      setTokenInput("");
      setShowKeyPanel(false);
      setConfigured(true);
      setMaskedToken(json.maskedToken ?? null);
      showToast({
        title: "개인 X API 키 연결 완료",
        description:
          "브라우저 HttpOnly 쿠키에 저장되었습니다. X API v2 타임라인으로 전환합니다.",
        variant: "success",
      });
      await loadXFeed(tierFilter, true);
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleDeleteCookieConfirm = () => {
    triggerHaptic("medium");
    openAlertDialog({
      title: "저장된 X API 키 쿠키를 삭제하시겠습니까?",
      description:
        "브라우저 쿠키에 보관된 Bearer Token이 즉시 파기되며, 무인증 자동 수집(X 공개 · Bluesky · 1차 블로그) 모드로 전환됩니다.",
      actionVerb: "삭제",
      isDestructive: true,
      onAction: async () => {
        await fetch("/api/x-feed", { method: "DELETE" });
        setConfigured(false);
        setMaskedToken(null);
        setShowKeyPanel(false);
        showToast({
          title: "API 키 쿠키 삭제됨",
          description: "무인증 공개 멀티채널 자동 수집 모드로 전환합니다.",
          variant: "info",
        });
        await loadXFeed(tierFilter, true);
      },
    });
  };

  const handleResummarizeTweet = async (item: XTimelineItem) => {
    setResummarizingId(item.id);
    try {
      const result = await summarizeWithBestEngine(
        `x-${item.id}`,
        `${item.authorName} (${item.handle})`,
        item.textOriginal,
        true
      );
      if (result) {
        const updater = (prev: XTimelineItem[]) =>
          prev.map((tw) =>
            tw.id === item.id
              ? {
                  ...tw,
                  summaryKo: result.summaryKo,
                  summarizedBy: result.engine,
                }
              : tw
          );
        setTweets(updater);
        setCustomTweets(updater);
        showToast({
          title: "포스트 요약 갱신 완료",
          description: `${result.engine}로 한국어 요약을 정제했습니다.`,
          variant: "success",
        });
      }
    } finally {
      setResummarizingId(null);
    }
  };

  const handleCopySummary = async (item: XTimelineItem) => {
    triggerHaptic("light");
    const payload = `[${item.tier}] ${item.authorName} (${item.handle}) · ${item.sourceLabel}\n${item.summaryKo}\n${item.url}`;
    try {
      await navigator.clipboard.writeText(payload);
      showToast({
        title: "요약 복사 완료",
        description: `${item.authorName} 포스트 요약과 원문 링크를 복사했습니다.`,
        variant: "success",
      });
    } catch {
      showToast({
        title: "복사 실패",
        description: "클립보드 접근 권한을 확인해 주세요.",
        variant: "warning",
      });
    }
  };

  const allTimelineTweets = useMemo(() => {
    const merged = [
      ...tweets,
      ...(tierFilter === "all" ? customTweets : customTweets.filter((c) => c.tier === tierFilter)),
    ];
    const seen = new Set<string>();
    const deduped: XTimelineItem[] = [];
    merged.sort(
      (a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso)
    );
    for (const tw of merged) {
      const key = tw.url.replace(/\/+$/, "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(tw);
    }
    return deduped;
  }, [tweets, customTweets, tierFilter]);

  const channelSummaryCounts = useMemo(() => {
    let xCount = 0;
    let bskyCount = 0;
    let rssCount = 0;
    let customCount = 0;
    for (const tw of allTimelineTweets) {
      if (excludeHype && tw.isHypeWarning) continue;
      if (tw.isCustom) customCount += 1;
      if (isXChannel(tw.sourceChannel)) xCount += 1;
      else if (tw.sourceChannel === "bluesky") bskyCount += 1;
      else if (tw.sourceChannel === "rss") rssCount += 1;
    }
    return {
      total: xCount + bskyCount + rssCount,
      xCount,
      bskyCount,
      rssCount,
      customCount,
    };
  }, [allTimelineTweets, excludeHype]);

  const filteredTweets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTimelineTweets.filter((tw) => {
      if (excludeHype && tw.isHypeWarning) return false;
      if (channelFilter === "custom" && !tw.isCustom) return false;
      if (channelFilter === "x" && !isXChannel(tw.sourceChannel)) return false;
      if (channelFilter === "bluesky" && tw.sourceChannel !== "bluesky")
        return false;
      if (channelFilter === "rss" && tw.sourceChannel !== "rss") return false;
      if (!q) return true;
      return (
        tw.authorName.toLowerCase().includes(q) ||
        tw.handle.toLowerCase().includes(q) ||
        tw.summaryKo.toLowerCase().includes(q) ||
        tw.textOriginal.toLowerCase().includes(q)
      );
    });
  }, [allTimelineTweets, excludeHype, channelFilter, searchQuery]);

  const filteredDirectoryAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return INFLUENCER_ACCOUNTS.filter((acc) => {
      if (tierFilter !== "all" && acc.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        acc.displayName.toLowerCase().includes(q) ||
        acc.handle.toLowerCase().includes(q) ||
        acc.affiliation.toLowerCase().includes(q) ||
        acc.signalTypes.toLowerCase().includes(q)
      );
    });
  }, [tierFilter, searchQuery]);

  const activeTierMeta = useMemo(
    () => TIER_METHODOLOGY.find((m) => m.tier === tierFilter) ?? null,
    [tierFilter]
  );

  const xSearchPack = useMemo(() => {
    const targets =
      tierFilter === "all"
        ? INFLUENCER_ACCOUNTS.filter((a) => a.tier === "S" || a.tier === "B").slice(0, 10)
        : filteredDirectoryAccounts.slice(0, 12);
    const fromClause = targets
      .map((a) => `from:${a.handle.replace(/^@/, "")}`)
      .join(" OR ");
    const query = `(${fromClause}) -filter:replies -filter:retweets`;
    const url = `https://x.com/search?q=${encodeURIComponent(query)}&f=live`;
    return { count: targets.length, query, url };
  }, [tierFilter, filteredDirectoryAccounts]);

  const handleCopyXQuery = async () => {
    triggerHaptic("light");
    try {
      await navigator.clipboard.writeText(xSearchPack.query);
      showToast({
        title: "X 고급 검색 쿼리 복사 완료",
        description: `${xSearchPack.count}인 통합 필터 쿼리가 클립보드에 복사되었습니다.`,
        variant: "success",
      });
    } catch {
      showToast({
        title: "복사 실패",
        description: "클립보드 접근 권한을 확인해 주세요.",
        variant: "warning",
      });
    }
  };

  const handleExportOpml = () => {
    triggerHaptic("light");
    const { xml, feedCount, curatedCount, customCount } =
      buildAtrcOpmlXml(customFeeds);
    const blob = new Blob([xml], { type: "text/x-opml+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const dateStr = new Date().toISOString().slice(0, 10);
    const link = document.createElement("a");
    link.href = url;
    link.download = `atrc-researchers-${dateStr}.opml`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    showToast({
      title: "OPML 2.0 구독 목록 내보내기 완료",
      description: `총 ${feedCount}개 RSS 피드(기본 연구자 ${curatedCount}개${
        customCount > 0 ? ` + 커스텀 ${customCount}개` : ""
      })를 다운로드했습니다.`,
      variant: "success",
    });
  };

  const modeCaption =
    feedMode === "x-api"
      ? "개인 X API v2 연동"
      : feedMode === "twitterapi-io"
        ? "서버 X 실시간 연동"
        : "API 키 없이 자동 수집 중";

  return (
    <section aria-labelledby="x-feed-heading" className="space-y-4 sm:space-y-7">
      {/* Header */}
      <div className="flex items-center sm:items-end justify-between gap-2 sm:gap-3">
        <div className="space-y-1 min-w-0">
          <h2
            id="x-feed-heading"
            className="text-xl sm:text-2xl font-extrabold tracking-tight text-base-content"
          >
            주요 인물 X · 소셜 피드
          </h2>
          <p
            className="hidden sm:block text-sm leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            별도 API 키 없이 X 공개 타임라인·Bluesky 공개 API·1차 연구 블로그에서 검증된 S~D 등급 30인의 최신 발언을 즉시 수집하고 한국어로 요약합니다.
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconArrowPath className="w-4 h-4" />}
            isLoading={isLoadingFeed}
            loadingLabel="수집 중…"
            onClick={() => loadXFeed(tierFilter, true)}
          >
            <span className="hidden sm:inline">최신 포스트 동기화</span>
            <span className="sm:hidden">동기화</span>
          </Button>
        </div>
      </div>

      {/* Subtle Editorial Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-3 border-b border-base-content/10 text-xs">
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
          style={{ color: "var(--label-secondary)" }}
        >
          <span className="font-semibold text-base-content">{modeCaption}</span>
          {activeChannels.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{activeChannels.join(" · ")}</span>
            </>
          )}
          {updatedAtIso && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {new Date(updatedAtIso).toLocaleTimeString("ko-KR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                기준
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0">
          <button
            type="button"
            onClick={handleExportOpml}
            className="min-h-11 px-1 inline-flex items-center gap-1.5 font-semibold text-base-content/75 hover:text-base-content transition-colors pst-press cursor-pointer"
          >
            <IconDownload className="w-3.5 h-3.5 text-primary" />
            <span>OPML 내보내기</span>
          </button>

          <button
            type="button"
            aria-expanded={showCustomPanel}
            onClick={() => {
              triggerHaptic("light");
              setShowCustomPanel((prev) => !prev);
              if (showKeyPanel) setShowKeyPanel(false);
            }}
            className="min-h-11 px-1 inline-flex items-center gap-1.5 font-semibold text-base-content/75 hover:text-base-content transition-colors pst-press"
          >
            <IconPlus className="w-3.5 h-3.5 text-primary" />
            <span>
              내 커스텀 피드 ({customFeeds.length}/{MAX_CUSTOM_FEEDS})
            </span>
            <IconChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showCustomPanel ? "rotate-180" : ""
              }`}
            />
          </button>

          <button
            type="button"
            aria-expanded={showKeyPanel}
            onClick={() => {
              triggerHaptic("light");
              setShowKeyPanel((prev) => !prev);
              if (showCustomPanel) setShowCustomPanel(false);
            }}
            className="min-h-11 px-1 inline-flex items-center gap-1.5 font-semibold text-base-content/75 hover:text-base-content transition-colors pst-press"
          >
            {configured ? (
              <>
                <IconCheckCircle className="w-3.5 h-3.5 text-success" />
                <span>개인 X API 키 활성 ({maskedToken ?? "설정됨"})</span>
              </>
            ) : (
              <>
                <IconLock className="w-3.5 h-3.5 opacity-70" />
                <span>개인 X API 키 연결 (선택)</span>
              </>
            )}
            <IconChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showKeyPanel ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {/* Collapsible User Custom Feeds Manager (SSRF-Safe Server Ingestion) */}
      {showCustomPanel && (
        <div className="p-5 sm:p-6 rounded-3xl material-regular space-y-5">
          <div className="space-y-1">
            <p className="text-xs font-bold text-base-content">
              내 커스텀 피드 직접 추가 (최대 {MAX_CUSTOM_FEEDS}개 · 브라우저 저장)
            </p>
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--label-secondary)" }}
            >
              원하는 Bluesky 핸들, HTTPS RSS/Atom 블로그, 또는 X 핸들을 추가하면 서버가 안전하게 수집·한국어 요약해 위 타임라인에 합칩니다.
            </p>
          </div>

          <form onSubmit={(e) => void handleAddCustomSource(e)} className="space-y-4">
            <div
              role="group"
              aria-label="커스텀 피드 소스 유형"
              className="flex flex-wrap items-center gap-4 border-b border-base-content/10 text-xs"
            >
              {(
                [
                  { id: "bluesky" as const, label: "Bluesky 핸들" },
                  { id: "rss" as const, label: "RSS · Atom URL" },
                  { id: "x" as const, label: "X 핸들" },
                ]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={customKind === opt.id}
                  onClick={() => {
                    triggerHaptic("selection");
                    setCustomKind(opt.id);
                  }}
                  className={`min-h-11 -mb-px pb-1 border-b-2 font-semibold transition-colors pst-press ${
                    customKind === opt.id
                      ? "border-primary text-base-content"
                      : "border-transparent text-base-content/60 hover:text-base-content"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <TextField
                  id="custom-feed-value-input"
                  label={
                    customKind === "bluesky"
                      ? "Bluesky 핸들"
                      : customKind === "rss"
                        ? "HTTPS RSS / Atom 주소"
                        : "X 핸들"
                  }
                  value={customValue}
                  onChange={setCustomValue}
                  placeholder={
                    customKind === "bluesky"
                      ? "예: paul.irish 또는 user.bsky.social"
                      : customKind === "rss"
                        ? "예: https://lilianweng.github.io/index.xml"
                        : "예: @OpenAI 또는 OpenAI"
                  }
                />
              </div>
              <div className="sm:col-span-4">
                <TextField
                  id="custom-feed-label-input"
                  label="표시 이름 (선택)"
                  value={customLabel}
                  onChange={setCustomLabel}
                  placeholder="예: Lilian Weng"
                />
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isLoadingCustom}
                  loadingLabel="수집 중…"
                  disabled={
                    !customValue.trim() ||
                    customFeeds.length >= MAX_CUSTOM_FEEDS
                  }
                  className="w-full"
                >
                  추가
                </Button>
              </div>
            </div>
          </form>

          {customFeeds.length > 0 && (
            <div className="divide-y divide-base-content/10 border-t border-base-content/10">
              {customFeeds.map((cf) => (
                <div
                  key={cf.id}
                  className="py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-primary uppercase">
                        {cf.kind}
                      </span>
                      <span className="font-bold text-base-content">
                        {cf.label}
                      </span>
                      <span
                        className="font-mono truncate"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        {cf.value}
                      </span>
                    </div>
                    {customErrors[cf.id] && (
                      <p className="text-[11px] text-warning">
                        수집 참고: {customErrors[cf.id]}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`${cf.label} 커스텀 피드 삭제`}
                    title="피드 삭제"
                    onClick={() => void handleRemoveCustomSource(cf.id)}
                    className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/60 hover:text-error hover:bg-error/10 shrink-0 pst-press"
                  >
                    <IconTrash className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Optional Personal X API Key Sheet */}
      {showKeyPanel && (
        <div className="p-5 sm:p-6 rounded-3xl material-regular space-y-5">
          {configured && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-base-content/10">
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-base-content">
                  개인 X API v2 Bearer Token 쿠키 활성 ({maskedToken})
                </p>
                <p style={{ color: "var(--label-secondary)" }}>
                  전체 30인 X 공식 Recent Search 엔드포인트로 우선 수집합니다.
                </p>
              </div>
              <Button
                variant="destructive"
                size="xs"
                opensModal
                leadingIcon={<IconTrash className="w-3.5 h-3.5" />}
                onClick={handleDeleteCookieConfirm}
              >
                쿠키 삭제
              </Button>
            </div>
          )}

          <form onSubmit={handleSaveToken} className="space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-base-content">
                {configured
                  ? "개인 X API v2 Bearer Token 교체"
                  : "선택 사항 · 30인 전체 X 공식 검색 확장"}
              </p>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--label-secondary)" }}
              >
                API 키가 없어도 공개 멀티채널로 자동 수집됩니다. 본인 계정의 X API v2 Bearer Token이 있다면 브라우저 HttpOnly 보안 쿠키(90일)에 저장해 30인 전체 X 타임라인을 직접 조회할 수 있습니다.
              </p>
            </div>

            <TextField
              id="x-bearer-token-input"
              label="X API v2 Bearer Token"
              type="password"
              autoComplete="off"
              value={tokenInput}
              onChange={setTokenInput}
              placeholder="AAAAAAAAAAAAAAAAAAAAAMLheAAAAAAA..."
              helperText="X Developer Portal (developer.x.com) → Projects & Apps → Keys and tokens → Bearer Token"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                aria-expanded={showSetupGuide}
                onClick={() => {
                  triggerHaptic("light");
                  setShowSetupGuide((prev) => !prev);
                }}
                className="min-h-11 px-1 text-xs font-semibold inline-flex items-center gap-1.5 text-base-content/70 hover:text-base-content pst-press"
              >
                <span>발급 방법 및 요금제 안내</span>
                <IconChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    showSetupGuide ? "rotate-180" : ""
                  }`}
                />
              </button>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSavingKey}
                loadingLabel="쿠키 저장 중…"
                disabled={tokenInput.trim().length < 20}
              >
                쿠키에 저장 및 전환
              </Button>
            </div>

            {showSetupGuide && (
              <div className="pt-3 border-t border-base-content/10 space-y-1.5 text-xs leading-relaxed">
                <p style={{ color: "var(--label-secondary)" }}>
                  1. <strong className="text-base-content">토큰 발급</strong>: developer.x.com 콘솔에서 Project 산하 App을 생성한 뒤 Read 권한의 Bearer Token을 붙여넣으세요 (`Bearer ` 접두사 및 URL 인코딩 자동 정제).
                </p>
                <p style={{ color: "var(--label-secondary)" }}>
                  2. <strong className="text-base-content">자동 폴백</strong>: 개인 토큰의 크레딧이 소진되거나 Rate Limit에 걸려도 피드가 비지 않도록 무인증 공개 멀티채널로 자동 전환됩니다.
                </p>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Tier, Channel & Search Controls */}
      <div className="space-y-2.5 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <div
            role="group"
            aria-label="인물 티어 등급 필터"
            className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-1.5 max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {(
              [
                { id: "all", label: `전체 (${INFLUENCER_ACCOUNTS.length}인)` },
                { id: "S", label: "S등급" },
                { id: "A", label: "A등급" },
                { id: "B", label: "B등급" },
                { id: "C", label: "C등급" },
                { id: "D", label: "D등급" },
              ] as const
            ).map((tab) => {
              const active = tierFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    triggerHaptic("selection");
                    setTierFilter(tab.id);
                    setChannelFilter("all");
                    void loadXFeed(tab.id, false);
                  }}
                  className={`shrink-0 whitespace-nowrap min-h-11 px-3.5 rounded-2xl text-xs font-semibold transition-colors pst-press ${
                    active
                      ? "bg-primary text-primary-content"
                      : "bg-base-100 text-base-content/75 hover:text-base-content border border-base-content/10"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2">
            <Switch
              label="과장 주의 자동 제외"
              checked={excludeHype}
              onChange={(checked) => {
                triggerHaptic("selection");
                setExcludeHype(checked);
              }}
            />

            <button
              type="button"
              onClick={() => {
                triggerHaptic("selection");
                setShowMobileSearch((v) => !v);
              }}
              aria-expanded={showMobileSearch || searchQuery.length > 0}
              aria-label="인물·키워드 검색창 열기"
              className={`sm:hidden shrink-0 inline-flex items-center gap-1.5 min-w-11 min-h-11 px-2.5 rounded-xl text-xs font-semibold transition-colors pst-press ${
                showMobileSearch || searchQuery.length > 0
                  ? "text-primary bg-primary/10"
                  : "text-base-content/75 hover:text-base-content"
              }`}
            >
              <IconSearch className="w-4 h-4" />
              <span>검색</span>
            </button>
          </div>
        </div>

        {/* Underline Channel Sub-Filter (Editorial, no pill boxes) */}
        <div
          role="group"
          aria-label="수집 채널 필터"
          className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-4 sm:gap-5 border-b border-base-content/10 max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {(
            [
              {
                id: "all" as const,
                label: "전체 채널",
                count: channelSummaryCounts.total,
              },
              {
                id: "x" as const,
                label: "X (트위터)",
                count: channelSummaryCounts.xCount,
              },
              {
                id: "bluesky" as const,
                label: "Bluesky",
                count: channelSummaryCounts.bskyCount,
              },
              {
                id: "rss" as const,
                label: "1차 블로그",
                count: channelSummaryCounts.rssCount,
              },
              ...(customFeeds.length > 0
                ? [
                    {
                      id: "custom" as const,
                      label: "내 커스텀",
                      count: channelSummaryCounts.customCount,
                    },
                  ]
                : []),
            ]
          ).map((ch) => {
            const active = channelFilter === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic("selection");
                  setChannelFilter(ch.id);
                }}
                className={`shrink-0 whitespace-nowrap min-h-11 -mb-px pb-1 border-b-2 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors pst-press ${
                  active
                    ? "border-primary text-base-content"
                    : "border-transparent text-base-content/60 hover:text-base-content"
                }`}
              >
                <span>{ch.label}</span>
                <span className="font-mono tabular-nums opacity-65">
                  {ch.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className={showMobileSearch || searchQuery ? "block" : "hidden sm:block"}>
          <TextField
            label="인물 · 기관 · 키워드 검색"
            value={searchQuery}
            onChange={setSearchQuery}
            inputMode="search"
            placeholder="이름, @핸들, 기관명(METR/Epoch) 또는 키워드 검색"
          />
        </div>

        {activeTierMeta && (
          <div className="px-4 py-3 rounded-2xl bg-base-200/45 border border-base-content/10 text-xs space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-base-content">
                {activeTierMeta.title}
              </span>
              <span className="font-mono text-base-content/70">
                신호 가중치 {activeTierMeta.weightRange}
              </span>
            </div>
            <p style={{ color: "var(--label-secondary)" }}>
              {activeTierMeta.evaluationCriteria}
            </p>
          </div>
        )}
      </div>

      {/* Live Auto-Collected Timeline Ledger (Always Visible Without API Key) */}
      <div className="space-y-4">
        {apiNotice && (
          <div className="px-4 py-3 border-l-2 border-base-content/30 text-xs leading-relaxed text-base-content/85">
            {apiNotice}
          </div>
        )}

        {isLoadingFeed && tweets.length === 0 ? (
          <div
            aria-busy="true"
            aria-label="소셜 타임라인 불러오는 중"
            className="rounded-3xl material-regular divide-y divide-base-content/10"
          >
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="p-6 space-y-3 animate-pulse">
                <div className="h-3 w-44 rounded bg-base-content/10" />
                <div className="h-4 w-full rounded bg-base-content/15" />
                <div className="h-4 w-2/3 rounded bg-base-content/10" />
              </div>
            ))}
          </div>
        ) : filteredTweets.length > 0 ? (
          <div className="rounded-3xl material-regular divide-y divide-base-content/10 overflow-hidden">
            {filteredTweets.map((tw) => {
              const isExpanded = expandedTweetId === tw.id;
              const isSummarizing = resummarizingId === tw.id;
              const hasMetrics =
                tw.metrics.likeCount > 0 ||
                tw.metrics.retweetCount > 0 ||
                tw.metrics.replyCount > 0;

              return (
                <article key={tw.id}>
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      triggerHaptic("light");
                      setExpandedTweetId((prev) =>
                        prev === tw.id ? null : tw.id
                      );
                    }}
                    className="w-full text-start px-5 sm:px-7 py-5 space-y-2 hover:bg-base-content/[0.025] transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono font-bold text-accent-primary">
                          [{tw.tier}]
                        </span>
                        <span className="font-bold text-base-content">
                          {tw.authorName}
                        </span>
                        <span
                          className="font-mono"
                          style={{ color: "var(--label-secondary)" }}
                        >
                          {tw.handle}
                        </span>
                        <span
                          className="font-mono"
                          style={{ color: "var(--label-secondary)" }}
                        >
                          · {tw.sourceLabel}
                        </span>
                      </div>

                      <span
                        className="font-mono tabular-nums"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        {formatRelativeTime(tw.createdAtIso, nowMs)}
                      </span>
                    </div>

                    <p className="text-sm sm:text-base font-medium leading-relaxed text-base-content">
                      {tw.summaryKo}
                    </p>
                  </button>

                  {isExpanded && (
                    <div className="px-5 sm:px-7 pb-5 pt-3 bg-base-200/35 border-t border-base-content/5 space-y-3">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-base-content/70">
                          {tw.sourceChannel === "rss"
                            ? "1차 블로그 원문"
                            : tw.sourceChannel === "bluesky"
                              ? "Bluesky 원문 포스트"
                              : "X 원문 포스트"}
                        </p>
                        <p
                          className="text-xs leading-relaxed whitespace-pre-line"
                          style={{ color: "var(--label-secondary)" }}
                        >
                          {tw.textOriginal}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                        <span
                          className="font-mono tabular-nums"
                          style={{ color: "var(--label-secondary)" }}
                        >
                          {hasMetrics
                            ? `좋아요 ${tw.metrics.likeCount.toLocaleString("ko-KR")} · 재게시 ${tw.metrics.retweetCount.toLocaleString("ko-KR")} · 답글 ${tw.metrics.replyCount.toLocaleString("ko-KR")} · `
                            : ""}
                          {tw.affiliation} ({tw.summarizedBy})
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            aria-pressed={savedSocialIds.includes(tw.id)}
                            aria-label={
                              savedSocialIds.includes(tw.id) ? "저장 해제" : "저장"
                            }
                            title={
                              savedSocialIds.includes(tw.id) ? "저장됨" : "저장"
                            }
                            onClick={() => handleToggleBookmarkPost(tw)}
                            className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl border transition-colors pst-press ${
                              savedSocialIds.includes(tw.id)
                                ? "border-primary/40 text-primary bg-primary/10"
                                : "border-base-content/15 text-base-content/80 hover:text-base-content hover:bg-base-content/5"
                            }`}
                          >
                            <IconBookmark
                              className="w-4 h-4"
                              filled={savedSocialIds.includes(tw.id)}
                            />
                          </button>

                          <button
                            type="button"
                            aria-label="요약 복사"
                            title="요약 복사"
                            onClick={() => void handleCopySummary(tw)}
                            className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl border border-base-content/15 text-base-content/80 hover:text-base-content hover:bg-base-content/5 pst-press"
                          >
                            <IconClipboard className="w-4 h-4" />
                          </button>

                          <Button
                            variant="soft"
                            size="xs"
                            leadingIcon={<IconSparkles className="w-3.5 h-3.5" />}
                            isLoading={isSummarizing}
                            loadingLabel="요약 중…"
                            onClick={() => handleResummarizeTweet(tw)}
                          >
                            재요약
                          </Button>

                          <a
                            href={tw.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
                          >
                            <span>{getExternalOpenLabel(tw.sourceChannel)}</span>
                            <IconExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title="표시할 포스트가 없습니다"
            description="다른 채널 탭이나 전체 등급을 선택하거나, 아래 X.com 실시간 타임라인에서 바로 확인해 보세요."
          />
        )}

        {/* Direct X.com Real-Time Search Strip */}
        <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-base-content/10">
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            선택한 등급({xSearchPack.count}인)의 X.com 전체 실시간 검색 결과로 바로 이동할 수도 있습니다.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyXQuery}
              className="min-h-11 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
            >
              <IconClipboard className="w-3.5 h-3.5" />
              <span>검색 쿼리 복사</span>
            </button>
            <a
              href={xSearchPack.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 bg-base-100 border border-primary/35 text-primary hover:bg-primary/5 pst-press"
            >
              <span>X.com 타임라인 바로 열기</span>
              <IconExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>

      {/* Curated Research-Backed Account Directory */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="text-base font-bold text-base-content">
            추적 대상 인물 · 검증 기관 디렉터리 ({filteredDirectoryAccounts.length}인)
          </h3>

          <button
            type="button"
            aria-expanded={showTierMethodology}
            onClick={() => {
              triggerHaptic("light");
              setShowTierMethodology((prev) => !prev);
            }}
            className="min-h-11 px-1 text-xs font-semibold inline-flex items-center gap-1.5 text-base-content/70 hover:text-base-content pst-press"
          >
            <span>티어 분류 기준 (S~D)</span>
            <IconChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showTierMethodology ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {showTierMethodology && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pb-1">
            {TIER_METHODOLOGY.map((meta) => (
              <div
                key={meta.tier}
                className="p-3.5 rounded-2xl bg-base-200/45 border border-base-content/10 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-base-content">
                    {meta.title}
                  </span>
                  <span className="font-mono text-[11px] opacity-70">
                    {meta.weightRange}
                  </span>
                </div>
                <p
                  className="leading-relaxed"
                  style={{ color: "var(--label-secondary)" }}
                >
                  {meta.subtitle}
                </p>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-3xl material-regular divide-y divide-base-content/10 overflow-hidden">
          {filteredDirectoryAccounts.map((acc) => {
            const cleanHandle = acc.handle.replace(/^@/, "");
            return (
              <div
                key={acc.id}
                className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-accent-primary">
                      {acc.tier}등급
                    </span>
                    <span className="text-sm font-bold text-base-content">
                      {acc.displayName}
                    </span>
                    <span
                      className="font-mono"
                      style={{ color: "var(--label-secondary)" }}
                    >
                      {acc.handle}
                    </span>
                    <span style={{ color: "var(--label-secondary)" }}>
                      · {acc.affiliation} · 적중 {acc.hitRate}% · 가중치 {acc.weight.toFixed(2)}
                    </span>
                  </div>
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {acc.signalTypes} —{" "}
                    <span className="text-base-content/75">
                      {acc.evidenceBasis}
                    </span>
                  </p>
                  <p className="text-[11px] opacity-65">
                    검증 규칙: {acc.filterRuleSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start sm:self-center">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("selection");
                      setTierFilter("all");
                      setChannelFilter("all");
                      setSearchQuery(acc.displayName);
                      setShowMobileSearch(true);
                      if (typeof window !== "undefined") {
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    }}
                    className="min-h-11 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-primary/35 text-primary hover:bg-primary/5 pst-press cursor-pointer"
                  >
                    <IconSearch className="w-3.5 h-3.5" />
                    <span>피드 필터</span>
                  </button>
                  {acc.blueskyHandle && (
                    <a
                      href={`https://bsky.app/profile/${acc.blueskyHandle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-11 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1 border border-base-content/12 text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
                    >
                      <span>Bluesky</span>
                      <IconExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    href={`https://x.com/${cleanHandle}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/12 text-base-content/80 hover:text-base-content hover:bg-base-content/5 pst-press"
                  >
                    <span>X</span>
                    <IconExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Link } from "next-view-transitions";
import type { LiveSignalItem } from "@/lib/server/liveIntel";
import {
  BASELINE_ANCHOR_MS,
  INCIDENT_CASE_FILES,
  INFLUENCER_ACCOUNTS,
} from "@/lib/data/eventHorizonData";
import { Button, EmptyState, Switch, TextField } from "@/components/ui";
import {
  IconArrowPath,
  IconBookmark,
  IconChevronDown,
  IconChevronRight,
  IconClipboard,
  IconDownload,
  IconExternalLink,
  IconSparkles,
} from "@/components/ui/icons";
import { useToast } from "@/context/OverlayContext";
import { triggerHaptic } from "@/lib/haptics";
import {
  ATRC_STORE_EVENT,
  DEFAULT_WATCHLIST_KEYWORDS,
  readSavedSignalIds,
  readWatchlistKeywords,
  toggleSavedSignal,
  writeWatchlistKeywords,
} from "@/lib/storage/atrcStore";

function findMatchedWatchlistKeyword(item: LiveSignalItem, keywords: string[]): string | null {
  if (keywords.length === 0) return null;
  const text = `${item.titleKo} ${item.summaryKo} ${item.titleOriginal} ${item.sourceName}`.toLowerCase();
  for (const kw of keywords) {
    const clean = kw.trim();
    if (clean.length >= 2 && text.includes(clean.toLowerCase())) {
      return clean;
    }
  }
  return null;
}

function formatRelativeKoreanTime(iso: string, nowMs: number): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "방금 전";
  const diffMinutes = Math.max(1, Math.floor((nowMs - parsed) / 60000));
  if (diffMinutes < 60) return `${diffMinutes}분 전`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}시간 전`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 14) return `${diffDays}일 전`;
  const d = new Date(parsed);
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

type CategoryFilter = "all" | "new" | "official" | "paper" | "ecosystem" | "watchlist" | "saved";
export type SignalTopicId = "reasoning" | "release" | "safety" | "infra" | "science" | "policy";

const SIGNAL_TOPIC_META: Array<{
  id: SignalTopicId;
  label: string;
  barClass: string;
}> = [
  { id: "reasoning", label: "추론 · 에이전트", barClass: "bg-primary" },
  { id: "release", label: "모델 · API 출시", barClass: "bg-secondary" },
  { id: "safety", label: "안전 · 정렬 · 평가", barClass: "bg-warning" },
  { id: "infra", label: "연산 · 반도체 · OSS", barClass: "bg-info" },
  { id: "science", label: "바이오 · 과학 · 월드", barClass: "bg-success" },
  { id: "policy", label: "경제 · 정책 · 거버넌스", barClass: "bg-base-content/40" },
];

function classifySignalTopic(item: LiveSignalItem): SignalTopicId {
  const hay = `${item.sourceName} ${item.titleOriginal} ${item.summaryOriginal} ${item.titleKo}`.toLowerCase();
  if (/(safety|alignment|interpret|eval|metr|benchmark|rsp|crypto|post-quantum|audit|hallucinat|security)/.test(hay)) {
    return "safety";
  }
  if (/(bio|protein|alphafold|science|medical|physics|climate|math|theorem|world model|genie)/.test(hay)) {
    return "science";
  }
  if (/(gpu|tpu|kernel|hbm|cluster|power|energy|gigawatt|open-source|open weight|github|oss|quantiz|flashattention)/.test(hay)) {
    return "infra";
  }
  if (/(policy|regulat|law|govern|compute cap|labor|econom|job|wage|ubi)/.test(hay)) {
    return "policy";
  }
  if (/(release|launch|introducing|announcing|api|model|gpt|claude|gemini|mistral|qwen|deepseek)/.test(hay)) {
    return "release";
  }
  return "reasoning";
}

export interface SignalRadarColumnProps {
  signals: LiveSignalItem[];
  activeSources?: string[];
  isLoading: boolean;
  updatedAtIso?: string;
  dailyDigestKo?: string;
  isGeneratingDigest?: boolean;
  onGenerateDigest?: () => Promise<void> | void;
  onRefreshLive: () => Promise<void> | void;
  onResummarizeItem: (item: LiveSignalItem) => Promise<void> | void;
  resummarizingId: string | null;
  compactPreview?: boolean;
  onViewAllSignals?: () => void;
  newSignalIds?: Set<string>;
  onMarkAllSeen?: () => void;
  initialSearchQuery?: string;
}

export function SignalRadarColumn({
  signals,
  activeSources = [],
  isLoading,
  updatedAtIso,
  dailyDigestKo,
  isGeneratingDigest = false,
  onGenerateDigest,
  onRefreshLive,
  onResummarizeItem,
  resummarizingId,
  compactPreview = false,
  onViewAllSignals,
  newSignalIds,
  onMarkAllSeen,
  initialSearchQuery,
}: SignalRadarColumnProps) {
  const [nowMs, setNowMs] = useState<number>(BASELINE_ANCHOR_MS);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [topicFilter, setTopicFilter] = useState<"all" | SignalTopicId>("all");
  const [excludeHype, setExcludeHype] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showSourceMatrix, setShowSourceMatrix] = useState<boolean>(false);
  const [showCaseArchives, setShowCaseArchives] = useState<boolean>(false);
  const [showWatchlistEditor, setShowWatchlistEditor] = useState<boolean>(false);
  const [digestExpanded, setDigestExpanded] = useState<boolean>(false);
  const [watchlistInput, setWatchlistInput] = useState<string>("");
  const [watchlistKeywords, setWatchlistKeywords] = useState<string[]>(DEFAULT_WATCHLIST_KEYWORDS);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);

  const { showToast } = useToast();

  useEffect(() => {
    if (!initialSearchQuery || compactPreview) return;
    const t = window.setTimeout(() => {
      setCategory("all");
      setTopicFilter("all");
      setSearchQuery(initialSearchQuery);
    }, 0);
    return () => window.clearTimeout(t);
  }, [initialSearchQuery, compactPreview]);

  useEffect(() => {
    const syncLocal = () => {
      setNowMs(Date.now());
      setBookmarkedIds(readSavedSignalIds());
      setWatchlistKeywords(readWatchlistKeywords());
    };
    const timer = window.setTimeout(syncLocal, 0);
    window.addEventListener(ATRC_STORE_EVENT, syncLocal);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(ATRC_STORE_EVENT, syncLocal);
    };
  }, [signals]);

  const handleAddWatchlistKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = watchlistInput.trim();
    if (cleaned.length < 2) return;
    if (watchlistKeywords.some((k) => k.toLowerCase() === cleaned.toLowerCase())) {
      setWatchlistInput("");
      return;
    }
    const next = [...watchlistKeywords, cleaned];
    setWatchlistKeywords(next);
    writeWatchlistKeywords(next);
    setWatchlistInput("");
    triggerHaptic("light");
  };

  const handleRemoveWatchlistKeyword = (kw: string) => {
    const prev = [...watchlistKeywords];
    const next = watchlistKeywords.filter((k) => k !== kw);
    setWatchlistKeywords(next);
    writeWatchlistKeywords(next);
    triggerHaptic("selection");
    showToast({
      title: `'${kw}' 관심 키워드 삭제됨`,
      variant: "info",
      undoLabel: "실행 취소",
      onUndo: () => {
        setWatchlistKeywords(prev);
        writeWatchlistKeywords(prev);
      },
    });
  };

  const toggleBookmark = (item: LiveSignalItem) => {
    triggerHaptic("selection");
    const savedNow = toggleSavedSignal(item);
    setBookmarkedIds(readSavedSignalIds());
    showToast({
      title: savedNow ? "통합 저장함에 보관됨" : "저장함에서 제거됨",
      description: savedNow
        ? "전체보기 > 통합 저장함에서 언제든 다시 확인할 수 있습니다."
        : "관심 시그널 북마크를 해제했습니다.",
      variant: "info",
    });
  };

  const handleCopyMarkdown = async (item: LiveSignalItem) => {
    triggerHaptic("light");
    const md = `**[${item.sourceName}] ${item.titleKo}**\n> ${item.summaryKo}\n- 원문: ${item.url}`;
    try {
      await navigator.clipboard.writeText(md);
      showToast({
        title: "마크다운 인용 복사 완료",
        description: "제목·요약·원문 링크가 클립보드에 복사되었습니다.",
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

  const handleExportSavedMarkdown = () => {
    triggerHaptic("light");
    const savedSignals = signals.filter((s) => bookmarkedIds.includes(s.id));
    if (savedSignals.length === 0) return;
    const lines = [
      `# ATRC 관심 시그널 모음 (${new Date().toISOString().slice(0, 10)})`,
      "",
      ...savedSignals.flatMap((s) => [
        `## [${s.sourceName}] ${s.titleKo}`,
        `- **등급**: ${s.signalGrade} | **게시일**: ${s.publishedIso.slice(0, 10)}`,
        `- **요약**: ${s.summaryKo}`,
        `- **원문**: ${s.url}`,
        "",
      ]),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `atrc-signals-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const watchlistMatchedCount = useMemo(
    () =>
      signals.filter(
        (item) =>
          (!excludeHype || !item.isHypeWarning) &&
          findMatchedWatchlistKeyword(item, watchlistKeywords) !== null
      ).length,
    [signals, excludeHype, watchlistKeywords]
  );

  const newMatchedCount = useMemo(() => {
    if (!newSignalIds || newSignalIds.size === 0) return 0;
    return signals.filter(
      (item) =>
        (!excludeHype || !item.isHypeWarning) && newSignalIds.has(item.id)
    ).length;
  }, [signals, excludeHype, newSignalIds]);

  const topicStats = useMemo(() => {
    const active = signals.filter((s) => !excludeHype || !s.isHypeWarning);
    const total = active.length;
    const counts: Record<SignalTopicId, number> = {
      reasoning: 0,
      release: 0,
      safety: 0,
      infra: 0,
      science: 0,
      policy: 0,
    };
    for (const s of active) {
      counts[classifySignalTopic(s)] += 1;
    }
    return {
      total,
      entries: SIGNAL_TOPIC_META.map((m) => ({
        ...m,
        count: counts[m.id],
        pct: total > 0 ? Math.round((counts[m.id] / total) * 100) : 0,
      })).filter((e) => e.count > 0),
    };
  }, [signals, excludeHype]);

  const filteredSignals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = signals.filter((item) => {
      if (category === "saved") {
        if (!bookmarkedIds.includes(item.id)) return false;
      } else if (category === "new") {
        if (excludeHype && item.isHypeWarning) return false;
        if (!newSignalIds?.has(item.id)) return false;
      } else if (category === "watchlist") {
        if (excludeHype && item.isHypeWarning) return false;
        if (!findMatchedWatchlistKeyword(item, watchlistKeywords)) return false;
      } else {
        if (excludeHype && item.isHypeWarning) return false;
        if (category !== "all" && item.sourceKind !== category) return false;
      }
      if (!compactPreview && topicFilter !== "all") {
        if (classifySignalTopic(item) !== topicFilter) return false;
      }
      if (!q) return true;
      return (
        item.titleKo.toLowerCase().includes(q) ||
        item.summaryKo.toLowerCase().includes(q) ||
        item.titleOriginal.toLowerCase().includes(q) ||
        item.sourceName.toLowerCase().includes(q)
      );
    });
    return compactPreview ? base.slice(0, 5) : base;
  }, [
    signals,
    excludeHype,
    category,
    topicFilter,
    searchQuery,
    compactPreview,
    bookmarkedIds,
    watchlistKeywords,
    newSignalIds,
  ]);

  const handleCopyFilteredSignals = async () => {
    const targets = filteredSignals.slice(0, 10);
    if (targets.length === 0) return;
    triggerHaptic("light");
    const md = [
      `# ATRC 필터링 시그널 (${targets.length}건 · ${new Date().toISOString().slice(0, 10)})`,
      "",
      ...targets.map(
        (s) =>
          `- **[${s.sourceName}]** ${s.titleKo}\n  - ${s.summaryKo}\n  - ${s.url}`
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(md);
      showToast({
        title: `현재 목록 ${targets.length}건 복사 완료`,
        description: "필터링된 시그널 요약과 원문 링크를 클립보드에 복사했습니다.",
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

  return (
    <section
      aria-labelledby={
        compactPreview ? "signals-preview-heading" : "signals-full-heading"
      }
      className="space-y-4 sm:space-y-6"
    >
      {/* Section Header */}
      <div className="flex items-center sm:items-end justify-between gap-2 sm:gap-3">
        <div className="space-y-1 min-w-0">
          <h2
            id={
              compactPreview ? "signals-preview-heading" : "signals-full-heading"
            }
            className="text-xl sm:text-2xl font-extrabold tracking-tight text-base-content"
          >
            실시간 검증 시그널
          </h2>
          <p
            className="hidden sm:block text-sm"
            style={{ color: "var(--label-secondary)" }}
          >
            OpenAI, Anthropic, Google DeepMind, Mistral AI, METR, Hugging Face, arXiv, GitHub OSS 원문을 자동 수집해 한국어로 요약합니다.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {compactPreview && onViewAllSignals ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onViewAllSignals();
              }}
              className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 text-base-content/80 hover:text-base-content hover:bg-base-content/5 pst-press"
            >
              <span>전체 시그널 보기</span>
              <IconChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<IconArrowPath className="w-4 h-4" />}
              loadingLabel="동기화 중…"
              isLoading={isLoading}
              onClick={() => onRefreshLive()}
            >
              <span className="hidden sm:inline">최신 동기화</span>
              <span className="sm:hidden">동기화</span>
            </Button>
          )}
        </div>
      </div>

      {/* Daily 1-Minute Intelligence Digest (Compact on Mobile so Live Signals Appear Above Fold) */}
      {dailyDigestKo && (
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 rounded-3xl material-regular border border-base-content/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-primary tracking-tight">
                오늘의 통합 AI 브리핑
              </span>
              <button
                type="button"
                aria-expanded={digestExpanded}
                onClick={() => {
                  triggerHaptic("light");
                  setDigestExpanded((prev) => !prev);
                }}
                className="sm:hidden min-h-11 -my-3 px-2 text-[11px] font-semibold text-base-content/65 hover:text-base-content pst-press"
              >
                {digestExpanded ? "접기" : "더 보기"}
              </button>
            </div>
            <p
              className={`text-xs sm:text-sm leading-relaxed text-base-content ${
                digestExpanded ? "" : "line-clamp-2 sm:line-clamp-none"
              }`}
            >
              {dailyDigestKo}
            </p>
          </div>
          {onGenerateDigest && (
            <div
              className={
                digestExpanded ? "block shrink-0" : "hidden sm:block shrink-0"
              }
            >
              <Button
                variant="soft"
                size="xs"
                leadingIcon={<IconSparkles className="w-3.5 h-3.5" />}
                isLoading={isGeneratingDigest}
                loadingLabel="브리핑 요약 중…"
                onClick={() => onGenerateDigest()}
                className="self-start sm:self-center"
              >
                온디바이스 종합 요약
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar (Full Signals View Only) */}
      {!compactPreview && (
        <div className="p-4 sm:p-5 rounded-3xl material-regular space-y-3 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="group"
              aria-label="시그널 출처 분류"
              className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-1.5 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {(
                [
                  { id: "all" as const, label: "전체" },
                  ...(newMatchedCount > 0
                    ? [{ id: "new" as const, label: `신규 (${newMatchedCount})` }]
                    : []),
                  { id: "official" as const, label: "공식 발표" },
                  { id: "paper" as const, label: "검증 · 평가" },
                  { id: "ecosystem" as const, label: "생태계 · OSS" },
                  { id: "watchlist" as const, label: `관심 키워드 (${watchlistMatchedCount})` },
                  {
                    id: "saved" as const,
                    label: `저장함 (${bookmarkedIds.filter((id) => signals.some((s) => s.id === id)).length})`,
                  },
                ]
              ).map((tab) => {
                const active = category === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic("selection");
                      setCategory(tab.id);
                    }}
                    className={`min-h-11 px-3.5 rounded-2xl text-xs font-semibold transition-colors shrink-0 whitespace-nowrap pst-press ${
                      active
                        ? "bg-primary text-primary-content"
                        : "bg-base-100 text-base-content/75 hover:text-base-content border border-base-content/10"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
              {newMatchedCount > 0 && onMarkAllSeen && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    onMarkAllSeen();
                    if (category === "new") setCategory("all");
                  }}
                  className="min-h-11 px-2.5 text-xs font-semibold text-base-content/65 hover:text-base-content transition-colors shrink-0 whitespace-nowrap pst-press"
                >
                  모두 읽음
                </button>
              )}
            </div>

            <Switch
              label="과장 주의 자동 제외"
              checked={excludeHype}
              onChange={(checked) => {
                triggerHaptic("selection");
                setExcludeHype(checked);
              }}
              className="sm:w-auto"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1">
              <TextField
                label="시그널 검색"
                value={searchQuery}
                onChange={setSearchQuery}
                inputMode="search"
                placeholder="모델명, 연구 키워드, 출처로 필터링"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                aria-expanded={showWatchlistEditor}
                onClick={() => {
                  triggerHaptic("light");
                  setShowWatchlistEditor((prev) => !prev);
                }}
                className={`min-h-11 px-3 rounded-2xl text-xs font-semibold border transition-colors pst-press ${
                  showWatchlistEditor
                    ? "bg-primary/10 border-primary/40 text-primary"
                    : "border-base-content/15 text-base-content/80 hover:text-base-content"
                }`}
              >
                워치리스트 설정 ({watchlistKeywords.length})
              </button>
              {filteredSignals.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopyFilteredSignals()}
                  className="min-h-11 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content/80 hover:text-base-content hover:bg-base-content/5 pst-press"
                >
                  <IconClipboard className="w-3.5 h-3.5" />
                  <span>현재 목록 복사</span>
                </button>
              )}
              {bookmarkedIds.some((id) => signals.some((s) => s.id === id)) && (
                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<IconDownload className="w-4 h-4" />}
                  onClick={handleExportSavedMarkdown}
                  className="shrink-0"
                >
                  저장함 .md 내보내기
                </Button>
              )}
            </div>
          </div>

          {topicStats.entries.length > 0 && (
            <div className="pt-3 border-t border-base-content/10 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-base-content/80">
                  오늘의 시그널 주제 분포 ({topicStats.total}건)
                </span>
                {topicFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setTopicFilter("all");
                    }}
                    className="min-h-11 -my-3 px-1.5 font-semibold text-primary hover:underline pst-press"
                  >
                    주제 필터 해제
                  </button>
                )}
              </div>

              <div
                className="h-1.5 w-full rounded-full bg-base-content/10 overflow-hidden flex"
                aria-hidden="true"
              >
                {topicStats.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className={`h-full transition-all duration-300 ${entry.barClass}`}
                    style={{
                      width: `${
                        topicStats.total > 0
                          ? (entry.count / topicStats.total) * 100
                          : 0
                      }%`,
                    }}
                  />
                ))}
              </div>

              <div
                role="group"
                aria-label="시그널 주제별 필터"
                className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {topicStats.entries.map((entry) => {
                  const active = topicFilter === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        triggerHaptic("selection");
                        setTopicFilter((prev) =>
                          prev === entry.id ? "all" : entry.id
                        );
                      }}
                      className={`shrink-0 whitespace-nowrap min-h-11 -mb-px border-b-2 px-1 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors pst-press cursor-pointer ${
                        active
                          ? "border-primary text-base-content"
                          : "border-transparent text-base-content/65 hover:text-base-content"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${entry.barClass}`}
                        aria-hidden="true"
                      />
                      <span>{entry.label}</span>
                      <span className="font-mono tabular-nums opacity-70">
                        {entry.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {showWatchlistEditor && (
            <div className="pt-4 border-t border-base-content/10 space-y-3">
              <form
                onSubmit={handleAddWatchlistKeyword}
                className="flex flex-col sm:flex-row sm:items-end gap-2.5"
              >
                <div className="flex-1">
                  <TextField
                    label="관심 키워드 추가 (브라우저 저장)"
                    value={watchlistInput}
                    onChange={setWatchlistInput}
                    placeholder="예: Fable, GPT-6, FrontierMath, DeepSeek"
                  />
                </div>
                <Button
                  type="submit"
                  variant="soft"
                  size="sm"
                  disabled={watchlistInput.trim().length < 2}
                >
                  추가
                </Button>
              </form>

              <div className="flex flex-wrap items-center gap-1.5">
                {watchlistKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => handleRemoveWatchlistKeyword(kw)}
                    className="min-h-11 px-3 rounded-xl text-xs font-semibold bg-base-200/75 border border-base-content/10 text-base-content hover:border-error/40 hover:text-error transition-colors pst-press inline-flex items-center gap-1.5"
                    title="클릭하여 키워드 삭제"
                  >
                    <span>{kw}</span>
                    <span className="opacity-60" aria-hidden="true">
                      ×
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Signal Ledger Sheet */}
      {isLoading && signals.length === 0 ? (
        <div
          aria-busy="true"
          aria-label="실시간 시그널 불러오는 중"
          className="rounded-3xl material-regular divide-y divide-base-content/10"
        >
          {Array.from({ length: compactPreview ? 4 : 6 }).map((_, idx) => (
            <div key={idx} className="p-6 space-y-3 animate-pulse">
              <div className="h-3 w-36 rounded bg-base-content/10" />
              <div className="h-5 w-3/4 rounded bg-base-content/15" />
              <div className="h-4 w-full rounded bg-base-content/10" />
            </div>
          ))}
        </div>
      ) : filteredSignals.length === 0 ? (
        <EmptyState
          title="조건에 일치하는 시그널이 없습니다"
          description="검색어나 분류 필터를 초기화하면 최신 글로벌 피드를 다시 확인할 수 있습니다."
          action={
            <Button
              variant="soft"
              size="sm"
              onClick={() => {
                setCategory("all");
                setSearchQuery("");
                setExcludeHype(true);
              }}
            >
              필터 초기화
            </Button>
          }
        />
      ) : (
        <div className="rounded-3xl material-regular divide-y divide-base-content/10 overflow-hidden">
          {filteredSignals.map((item) => {
            const isExpanded = expandedId === item.id;
            const isSummarizingThis = resummarizingId === item.id;

            const dotClass =
              item.signalGrade === "공식 발표"
                ? "bg-primary"
                : item.signalGrade === "검증 논문"
                ? "bg-secondary"
                : item.isHypeWarning
                ? "bg-warning"
                : "bg-base-content/40";
            const matchedKw = findMatchedWatchlistKeyword(item, watchlistKeywords);

            return (
              <article key={item.id} className="transition-colors">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => {
                    triggerHaptic("light");
                    setExpandedId((prev) => (prev === item.id ? null : item.id));
                  }}
                  className="w-full text-start px-5 sm:px-7 py-5 sm:py-6 hover:bg-base-content/[0.025] transition-colors space-y-2.5 focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {/* Quiet Metadata Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-base-content">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${dotClass}`}
                          aria-hidden="true"
                        />
                        <span>{item.sourceName}</span>
                      </span>
                      <span
                        className="text-base-content/50"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        {item.signalGrade}
                      </span>
                      {newSignalIds?.has(item.id) && (
                        <span className="font-mono font-bold text-primary">
                          NEW
                        </span>
                      )}
                      {matchedKw && (
                        <span className="font-semibold text-primary">
                          · 관심: {matchedKw}
                        </span>
                      )}
                      {item.metricsLabel && (
                        <span
                          className="font-mono tabular-nums"
                          style={{ color: "var(--label-secondary)" }}
                        >
                          {item.metricsLabel}
                        </span>
                      )}
                    </div>

                    <span
                      className="font-mono tabular-nums"
                      style={{ color: "var(--label-secondary)" }}
                    >
                      {formatRelativeKoreanTime(item.publishedIso, nowMs)}
                    </span>
                  </div>

                  {/* Headline */}
                  <h3 className="text-base sm:text-lg font-bold tracking-tight text-base-content leading-snug">
                    {item.titleKo}
                  </h3>

                  {/* Concise 2-Sentence Auto-Summary */}
                  <p
                    className="text-sm leading-relaxed"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {item.summaryKo}
                  </p>
                </button>

                {/* Progressive Disclosure Details */}
                {isExpanded && (
                  <div className="px-5 sm:px-7 pb-6 pt-1 space-y-4 border-t border-base-content/5 bg-base-200/35">
                    <div className="pt-3 space-y-1.5">
                      <p className="text-xs font-semibold text-base-content/70">
                        원문 표제 및 초록
                      </p>
                      <p className="text-xs font-semibold text-base-content">
                        {item.titleOriginal}
                      </p>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        {item.summaryOriginal}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span
                        className="text-xs"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        요약 엔진: {item.summarizedBy}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleBookmark(item)}
                          aria-pressed={bookmarkedIds.includes(item.id)}
                          aria-label={bookmarkedIds.includes(item.id) ? "저장 해제" : "저장"}
                          title={bookmarkedIds.includes(item.id) ? "저장됨" : "저장"}
                          className={`min-w-11 min-h-11 rounded-2xl inline-flex items-center justify-center transition-colors pst-press cursor-pointer ${
                            bookmarkedIds.includes(item.id)
                              ? "text-primary bg-primary/10"
                              : "text-base-content/70 hover:text-base-content hover:bg-base-content/8"
                          }`}
                        >
                          <IconBookmark
                            className="w-4 h-4"
                            filled={bookmarkedIds.includes(item.id)}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyMarkdown(item)}
                          aria-label="요약 복사"
                          title="요약 복사"
                          className="min-w-11 min-h-11 rounded-2xl inline-flex items-center justify-center text-base-content/70 hover:text-base-content hover:bg-base-content/8 transition-colors pst-press cursor-pointer"
                        >
                          <IconClipboard className="w-4 h-4" />
                        </button>

                        <Button
                          variant="soft"
                          size="xs"
                          leadingIcon={<IconSparkles className="w-3.5 h-3.5" />}
                          isLoading={isSummarizingThis}
                          loadingLabel="온디바이스 요약 중…"
                          onClick={() => onResummarizeItem(item)}
                        >
                          온디바이스 LLM 재요약
                        </Button>

                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
                        >
                          <span>원문 열기</span>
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
      )}

      {updatedAtIso && (
        <p
          className="text-xs text-end font-mono tabular-nums"
          style={{ color: "var(--label-secondary)" }}
        >
          최근 자동 수집 시각:{" "}
          {new Date(updatedAtIso).toLocaleTimeString("ko-KR", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      )}

      {/* Full View Reference Disclosures: Credibility Criteria & Incident Archives */}
      {!compactPreview && (
        <div className="pt-4 space-y-3">
          <div className="rounded-3xl material-regular overflow-hidden">
            <button
              type="button"
              aria-expanded={showSourceMatrix}
              onClick={() => {
                triggerHaptic("light");
                setShowSourceMatrix((prev) => !prev);
              }}
              className="w-full min-h-14 px-6 py-4 flex items-center justify-between gap-4 text-start pst-press"
            >
              <div>
                <p className="text-sm font-bold text-base-content">
                  소셜·평가기관 발신원 신뢰도 가중치 기준표 ({INFLUENCER_ACCOUNTS.length}개 검증 채널)
                </p>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--label-secondary)" }}
                >
                  1차 랩 수장(S등급)부터 독립 검증기관(B등급), 오픈웨이트(C등급), 비판·큐레이션(D등급)까지의 가중치 기준
                </p>
              </div>
              <IconChevronDown
                className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                  showSourceMatrix ? "rotate-180" : ""
                }`}
              />
            </button>

            {showSourceMatrix && (
              <div className="border-t border-base-content/10 space-y-3">
                {activeSources.length > 0 && (
                  <div className="px-6 pt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-base-content me-1">
                      실시간 응답 소스 ({activeSources.length}):
                    </span>
                    {activeSources.map((src) => (
                      <span
                        key={src}
                        className="px-2 py-0.5 rounded-lg bg-base-200/75 text-base-content/80 font-mono"
                      >
                        {src}
                      </span>
                    ))}
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead>
                      <tr className="border-b border-base-content/10 text-base-content/60">
                        <th className="py-3 px-6 text-start font-semibold">등급</th>
                        <th className="py-3 px-4 text-start font-semibold">발신원</th>
                        <th className="py-3 px-4 text-start font-semibold">소속 및 선정 근거</th>
                        <th className="py-3 px-4 text-end font-semibold">적중 · 가중치</th>
                        <th className="py-3 px-6 text-start font-semibold">검증 규칙</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-base-content/8">
                      {INFLUENCER_ACCOUNTS.map((acc) => (
                        <tr key={acc.id}>
                          <td className="py-3 px-6 font-mono font-bold text-base-content">
                            {acc.tier}
                          </td>
                          <td className="py-3 px-4 font-semibold text-base-content whitespace-nowrap">
                            {acc.displayName}{" "}
                            <span className="font-mono font-normal opacity-60">
                              {acc.handle}
                            </span>
                          </td>
                          <td
                            className="py-3 px-4"
                            style={{ color: "var(--label-secondary)" }}
                          >
                            <div className="font-medium text-base-content/85">{acc.affiliation}</div>
                            <div className="text-[11px] opacity-80">{acc.evidenceBasis}</div>
                          </td>
                          <td className="py-3 px-4 text-end font-mono tabular-nums text-base-content whitespace-nowrap">
                            {acc.hitRate}% · {acc.weight.toFixed(2)}
                          </td>
                          <td
                            className="py-3 px-6"
                            style={{ color: "var(--label-secondary)" }}
                          >
                            {acc.filterRuleSummary}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-3xl material-regular overflow-hidden">
            <button
              type="button"
              aria-expanded={showCaseArchives}
              onClick={() => {
                triggerHaptic("light");
                setShowCaseArchives((prev) => !prev);
              }}
              className="w-full min-h-14 px-6 py-4 flex items-center justify-between gap-4 text-start pst-press"
            >
              <div>
                <p className="text-sm font-bold text-base-content">
                  주요 루머 교차검증 아카이브
                </p>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--label-secondary)" }}
                >
                  대형 미확인 주장과 사후 검증 타임라인 기록
                </p>
              </div>
              <IconChevronDown
                className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                  showCaseArchives ? "rotate-180" : ""
                }`}
              />
            </button>

            {showCaseArchives && (
              <div className="border-t border-base-content/10 divide-y divide-base-content/10">
                {INCIDENT_CASE_FILES.map((file) => (
                  <div
                    key={file.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-base-content/70">
                          {file.caseCode}
                        </span>
                        <span style={{ color: "var(--label-secondary)" }}>
                          {file.statusLabel}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-base-content">
                        {file.title}
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        {file.findingSummary}
                      </p>
                    </div>
                    <Link
                      href={`/preview/${file.id}`}
                      className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content hover:bg-base-content/5 shrink-0 self-start sm:self-center pst-press"
                    >
                      <span>기록 열람…</span>
                      <IconChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

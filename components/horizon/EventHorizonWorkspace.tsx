"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppShell,
  type SectionMeta,
} from "@/components/layout/AppShell";
import {
  ErrorBoundary,
  Kbd,
  type BottomBarItem,
  type CommandMenuItem,
  type SidebarNavItem,
} from "@/components/ui";
import {
  IconArrowPath,
  IconBookmark,
  IconChart,
  IconCompass,
  IconDocument,
  IconDownload,
  IconExternalLink,
  IconGrid,
  IconLayers,
  IconMenu,
  IconSliders,
  IconSparkles,
  IconUser,
} from "@/components/ui/icons";
import { useModal, useToast } from "@/context/OverlayContext";
import {
  CORE_BENCHMARKS,
  INFLUENCER_ACCOUNTS,
  LAB_SCOREBOARD,
} from "@/lib/data/eventHorizonData";
import type {
  LiveFrontierModel,
  LiveIntelPayload,
  LiveSignalItem,
  PredictionMarketItem,
} from "@/lib/server/liveIntel";
import {
  probeInitialOnDeviceStatus,
  readCachedLocalSummaries,
  summarizeWithBestEngine,
  useOnDeviceAi,
} from "@/lib/ai/onDeviceLlm";
import { triggerPwaInstallPrompt, usePwaInstall } from "@/lib/pwaInstall";
import {
  ATRC_STORE_EVENT,
  computeNewSignalIds,
  dispatchKeywordBrowserNotifications,
  initializeSessionVisitTracker,
  markSignalsAsSeen,
  matchSignalWatchlist,
  readVisitState,
  readWatchlistKeywords,
  recordTelemetrySnapshot,
  syncLegacySignalSnapshots,
  type VisitDeltaState,
} from "@/lib/storage/atrcStore";
import { HeroMultiClock } from "./HeroMultiClock";
import { IntelligenceVelocityChart } from "./IntelligenceVelocityChart";
import { SignalRadarColumn } from "./SignalRadarColumn";
import { FrontierModelsSection, MacroFutureSection } from "./CoreMetricsColumn";
import { PersonalXFeedSection } from "./PersonalXFeedSection";
import { OnDeviceAiModalBody } from "./OnDeviceAiPanel";
import { AllMenuSection, type AllMenuTab } from "./AllMenuSection";
import { MilestoneReadinessSection } from "./MilestoneReadinessSection";

function SectionBoundary({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <ErrorBoundary
      fallback={({ error, reset }) => (
        <section
          role="alert"
          aria-live="assertive"
          className="py-6 border-y border-error/25 space-y-3"
        >
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-widest text-error">
              섹션 렌더링 격리 · {title}
            </p>
            <p className="text-sm font-semibold text-base-content">
              이 영역을 표시하는 중 일시적인 오류가 발생했습니다.
            </p>
            <p
              className="text-xs leading-relaxed break-keep"
              style={{ color: "var(--label-secondary)" }}
            >
              {error.message || "다른 관측 섹션은 정상적으로 이용할 수 있습니다."}
            </p>
          </div>
          <button
            type="button"
            onClick={reset}
            className="min-h-11 px-4 rounded-2xl border border-base-content/15 text-xs font-semibold text-base-content hover:border-primary/40 transition-colors pst-press"
          >
            다시 시도
          </button>
        </section>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

export type HorizonSectionId =
  | "overview"
  | "signals"
  | "x-feed"
  | "models"
  | "macro"
  | "more";

export const HORIZON_PAGE_CONFIG: {
  pageTitle: string;
  pageSubtitle: string;
  sections: Record<HorizonSectionId, SectionMeta>;
} = {
  pageTitle: "ATRC",
  pageSubtitle:
    "실시간 AI 시그널 자동 요약, 인물 X 모아보기 및 특이점 · 거시 전환 관측소",
  sections: {
    overview: {
      title: "관측 요약",
      badge: "실시간 관측",
      description: "중위 도달 시계, 최신 검증 시그널 및 프론티어 모델 요약",
    },
    signals: {
      title: "실시간 시그널",
      badge: "자동 요약",
      description: "공식 발표, 학술 프리프린트, 생태계 동향 실시간 수집 및 온디바이스 요약",
    },
    "x-feed": {
      title: "인물 X 피드",
      badge: "자동 수집",
      description: "API 키 없이 X 공개·Bluesky·1차 블로그에서 직접 검증 S~D 등급 30인 타임라인 자동 수집",
    },
    models: {
      title: "프론티어 지능",
      badge: "레지스트리",
      description: "실시간 모델 레지스트리, 자율 과업 추세 및 미포화 추론 벤치마크",
    },
    macro: {
      title: "거시 · 미래",
      badge: "12대 지표",
      description: "설비투자·고용 전환 12대 지표 및 바이오·인프라 마일스톤",
    },
    more: {
      title: "전체보기",
      badge: "도구 · 보관함",
      description: "통합 저장함, 오늘의 브리핑 리포트, 키워드 알림 및 JSON 설정 백업",
    },
  },
};

const SIDEBAR_NAV_ITEMS: SidebarNavItem[] = [
  {
    id: "overview",
    label: "관측 요약",
    icon: <IconGrid className="w-5 h-5" />,
    activeIcon: <IconGrid className="w-5 h-5" filled />,
  },
  {
    id: "signals",
    label: "실시간 시그널",
    icon: <IconCompass className="w-5 h-5" />,
    activeIcon: <IconCompass className="w-5 h-5" filled />,
  },
  {
    id: "x-feed",
    label: "인물 X 피드",
    icon: <IconUser className="w-5 h-5" />,
    activeIcon: <IconUser className="w-5 h-5" filled />,
  },
  {
    id: "models",
    label: "프론티어 지능",
    icon: <IconLayers className="w-5 h-5" />,
    activeIcon: <IconLayers className="w-5 h-5" filled />,
  },
  {
    id: "macro",
    label: "거시 · 미래",
    icon: <IconChart className="w-5 h-5" />,
    activeIcon: <IconChart className="w-5 h-5" filled />,
  },
  {
    id: "more",
    label: "전체보기",
    icon: <IconMenu className="w-5 h-5" />,
    activeIcon: <IconMenu className="w-5 h-5" filled />,
  },
];

// Strictly 5 items (pstui Mobile TabBar rule: 3~5 items max; Overview/Home moved to top Home button)
const MOBILE_TAB_ITEMS: BottomBarItem[] = [
  {
    id: "signals",
    label: "시그널",
    icon: <IconCompass className="w-5 h-5" />,
    activeIcon: <IconCompass className="w-5 h-5" filled />,
  },
  {
    id: "x-feed",
    label: "X 피드",
    icon: <IconUser className="w-5 h-5" />,
    activeIcon: <IconUser className="w-5 h-5" filled />,
  },
  {
    id: "models",
    label: "지능",
    icon: <IconLayers className="w-5 h-5" />,
    activeIcon: <IconLayers className="w-5 h-5" filled />,
  },
  {
    id: "macro",
    label: "거시",
    icon: <IconChart className="w-5 h-5" />,
    activeIcon: <IconChart className="w-5 h-5" filled />,
  },
  {
    id: "more",
    label: "전체보기",
    icon: <IconMenu className="w-5 h-5" />,
    activeIcon: <IconMenu className="w-5 h-5" filled />,
  },
];

const SNAPSHOT_STORAGE_KEY = "eh_last_intel_snapshot_v1";

function applyLocalSummaryCache(items: LiveSignalItem[]): LiveSignalItem[] {
  const cached = readCachedLocalSummaries();
  return items.map((item) => {
    const hit = cached[item.id];
    if (!hit) return item;
    return {
      ...item,
      summaryKo: hit.summaryKo,
      summarizedBy: hit.engine,
    };
  });
}

function readOfflineSnapshot(): LiveIntelPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveIntelPayload;
    if (!Array.isArray(parsed?.signals)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeOfflineSnapshot(payload: LiveIntelPayload) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues
  }
}

export interface EventHorizonWorkspaceProps {
  pageTitle?: string;
  pageSubtitle?: string;
  sections?: Record<string, SectionMeta>;
  initialSection?: HorizonSectionId;
  streamingSlot?: React.ReactNode;
}

export function EventHorizonWorkspace({
  pageTitle = HORIZON_PAGE_CONFIG.pageTitle,
  pageSubtitle = HORIZON_PAGE_CONFIG.pageSubtitle,
  sections = HORIZON_PAGE_CONFIG.sections,
  initialSection = "overview",
  streamingSlot,
}: EventHorizonWorkspaceProps) {
  const [activeSection, setActiveSection] =
    useState<HorizonSectionId>(initialSection);
  const [allMenuTab, setAllMenuTab] = useState<AllMenuTab>("saved");
  const [sectionHistory, setSectionHistory] = useState<HorizonSectionId[]>([]);
  const [hasBrowserBack, setHasBrowserBack] = useState<boolean>(false);
  const [signals, setSignals] = useState<LiveSignalItem[]>([]);
  const [liveModels, setLiveModels] = useState<LiveFrontierModel[]>([]);
  const [predictionMarkets, setPredictionMarkets] = useState<
    PredictionMarketItem[]
  >([]);
  const [dailyDigestKo, setDailyDigestKo] = useState<string>("");
  const [isGeneratingDigest, setIsGeneratingDigest] = useState<boolean>(false);
  const [activeSources, setActiveSources] = useState<string[]>([]);
  const [updatedAtIso, setUpdatedAtIso] = useState<string | undefined>(
    undefined
  );
  const [liveStats, setLiveStats] = useState<
    LiveIntelPayload["stats"] | undefined
  >(undefined);
  const [isLoadingIntel, setIsLoadingIntel] = useState<boolean>(true);
  const [resummarizingId, setResummarizingId] = useState<string | null>(null);
  const [visitState, setVisitState] = useState<VisitDeltaState>({
    lastVisitedIso: null,
    previousVisitedIso: null,
    seenSignalIds: [],
  });
  const [watchlistKeywords, setWatchlistKeywords] = useState<string[]>([]);
  const [sectionSearchSeed, setSectionSearchSeed] = useState<{
    section: HorizonSectionId;
    query: string;
    nonce: number;
  } | null>(null);

  const aiStatus = useOnDeviceAi();
  const pwaState = usePwaInstall();
  const { openModal } = useModal();
  const { showToast } = useToast();

  useEffect(() => {
    if (typeof window === "undefined") return;
    let sameOriginReferrer = false;
    try {
      if (document.referrer) {
        sameOriginReferrer =
          new URL(document.referrer).origin === window.location.origin;
      }
    } catch {
      sameOriginReferrer = false;
    }
    const timer = window.setTimeout(() => {
      setHasBrowserBack(sameOriginReferrer && window.history.length > 1);
      setVisitState(initializeSessionVisitTracker());
      setWatchlistKeywords(readWatchlistKeywords());
      if (initialSection === "overview") {
        const secParam = new URLSearchParams(window.location.search).get("section");
        if (
          secParam === "signals" ||
          secParam === "x-feed" ||
          secParam === "models" ||
          secParam === "macro" ||
          secParam === "more"
        ) {
          setActiveSection(secParam);
        }
      }
    }, 0);
    const syncStore = () => {
      setVisitState(readVisitState());
      setWatchlistKeywords(readWatchlistKeywords());
    };
    window.addEventListener(ATRC_STORE_EVENT, syncStore);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(ATRC_STORE_EVENT, syncStore);
    };
  }, [initialSection]);

  const newSignalIds = useMemo(
    () => computeNewSignalIds(signals, visitState),
    [signals, visitState]
  );

  const newWatchlistCount = useMemo(() => {
    if (newSignalIds.size === 0 || watchlistKeywords.length === 0) return 0;
    return signals.filter(
      (s) =>
        !s.isHypeWarning &&
        newSignalIds.has(s.id) &&
        matchSignalWatchlist(s, watchlistKeywords) !== null
    ).length;
  }, [signals, newSignalIds, watchlistKeywords]);

  const handleMarkAllSignalsSeen = useCallback(() => {
    markSignalsAsSeen(signals.map((s) => s.id));
    setVisitState(readVisitState());
  }, [signals]);

  const fetchLiveIntel = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (!silent) setIsLoadingIntel(true);
      try {
        const res = await fetch(
          forceRefresh ? "/api/live-intel?refresh=1" : "/api/live-intel",
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const payload = (await res.json()) as LiveIntelPayload;
        const mergedSignals = applyLocalSummaryCache(payload.signals ?? []);
        setSignals(mergedSignals);
        setLiveModels(payload.liveModels ?? []);
        setPredictionMarkets(payload.predictionMarkets ?? []);
        if (payload.dailyDigestKo) {
          setDailyDigestKo(payload.dailyDigestKo);
        }
        setActiveSources(payload.activeSources ?? []);
        setUpdatedAtIso(payload.updatedAtIso);
        setLiveStats(payload.stats);
        if (mergedSignals.length > 0 || (payload.liveModels?.length ?? 0) > 0) {
          recordTelemetrySnapshot(payload);
        }
        if (mergedSignals.length > 0) {
          writeOfflineSnapshot(payload);
          syncLegacySignalSnapshots(mergedSignals);

          // Seed initial visit seen-list quietly for first-time visitors so next visit tracks true deltas
          const currentVisit = readVisitState();
          if (
            !currentVisit.previousVisitedIso &&
            currentVisit.seenSignalIds.length === 0
          ) {
            markSignalsAsSeen(mergedSignals.map((s) => s.id));
            setVisitState(readVisitState());
          } else {
            dispatchKeywordBrowserNotifications(
              mergedSignals,
              readWatchlistKeywords()
            );
          }
        }

        if (forceRefresh) {
          showToast({
            title: "실시간 피드 동기화 완료",
            description: `${mergedSignals.length}건의 최신 시그널과 ${payload.liveModels.length}개 모델을 갱신했습니다.`,
            variant: "success",
          });
        }
      } catch {
        const snap = readOfflineSnapshot();
        if (snap) {
          setSignals(applyLocalSummaryCache(snap.signals ?? []));
          setLiveModels(snap.liveModels ?? []);
          setPredictionMarkets(snap.predictionMarkets ?? []);
          if (snap.dailyDigestKo) setDailyDigestKo(snap.dailyDigestKo);
          setActiveSources(snap.activeSources ?? []);
          setUpdatedAtIso(snap.updatedAtIso);
          setLiveStats(snap.stats);
        }
        if (forceRefresh) {
          showToast({
            title: "피드 갱신 지연",
            description: snap
              ? "오프라인 캐시 스냅샷을 표시합니다. 연결 복구 시 자동 재동기화됩니다."
              : "네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
            variant: "warning",
          });
        }
      } finally {
        if (!silent) setIsLoadingIntel(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const [, status] = await Promise.all([
        fetchLiveIntel(false, false),
        probeInitialOnDeviceStatus(),
      ]);

      if (
        !cancelled &&
        (status.chromeBuiltinAvailable || status.ollamaModelName)
      ) {
        setSignals((current) => {
          const candidates = current.slice(0, 2);
          void (async () => {
            for (const item of candidates) {
              if (cancelled) break;
              const refined = await summarizeWithBestEngine(
                item.id,
                item.titleOriginal,
                item.summaryOriginal
              );
              if (refined && !cancelled) {
                setSignals((prev) =>
                  prev.map((s) =>
                    s.id === item.id
                      ? {
                          ...s,
                          summaryKo: refined.summaryKo,
                          summarizedBy: refined.engine,
                        }
                      : s
                  )
                );
              }
            }
          })();
          return current;
        });
      }
    };

    void bootstrap();

    const interval = window.setInterval(() => {
      void fetchLiveIntel(false, true);
    }, 5 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [fetchLiveIntel]);

  const handleResummarizeItem = useCallback(
    async (item: LiveSignalItem) => {
      setResummarizingId(item.id);
      try {
        const result = await summarizeWithBestEngine(
          item.id,
          item.titleOriginal,
          item.summaryOriginal,
          true
        );
        if (result) {
          setSignals((prev) =>
            prev.map((s) =>
              s.id === item.id
                ? {
                    ...s,
                    summaryKo: result.summaryKo,
                    summarizedBy: result.engine,
                  }
                : s
            )
          );
          showToast({
            title: "요약 정제 완료",
            description: `${result.engine}로 요약을 갱신했습니다.`,
            variant: "success",
          });
        }
      } finally {
        setResummarizingId(null);
      }
    },
    [showToast]
  );

  const handleGenerateDailyDigest = useCallback(async () => {
    if (signals.length === 0) return;
    setIsGeneratingDigest(true);
    try {
      const combinedSource = signals
        .filter((s) => !s.isHypeWarning)
        .slice(0, 5)
        .map((s) => `[${s.sourceName}] ${s.titleOriginal}: ${s.summaryOriginal}`)
        .join("\n");
      const result = await summarizeWithBestEngine(
        `daily-digest-${signals[0]?.id ?? "latest"}`,
        "오늘의 AI · 특이점 시그널 통합 브리핑",
        combinedSource,
        true
      );
      if (result) {
        setDailyDigestKo(result.summaryKo);
        showToast({
          title: "통합 브리핑 생성 완료",
          description: `${result.engine}로 오늘의 주요 시그널을 통합 요약했습니다.`,
          variant: "success",
        });
      }
    } finally {
      setIsGeneratingDigest(false);
    }
  }, [signals, showToast]);

  const handleBatchSummarizeVisible = useCallback(async () => {
    const targets = signals.slice(0, 4);
    for (const item of targets) {
      setResummarizingId(item.id);
      const result = await summarizeWithBestEngine(
        item.id,
        item.titleOriginal,
        item.summaryOriginal,
        aiStatus.workerState === "ready"
      );
      if (result) {
        setSignals((prev) =>
          prev.map((s) =>
            s.id === item.id
              ? {
                  ...s,
                  summaryKo: result.summaryKo,
                  summarizedBy: result.engine,
                }
              : s
          )
        );
      }
    }
    setResummarizingId(null);
    showToast({
      title: "상위 시그널 요약 갱신 완료",
      description: "온디바이스 캐시에 최신 요약본이 저장되었습니다.",
      variant: "success",
    });
  }, [signals, aiStatus.workerState, showToast]);

  const handleOpenAiModal = useCallback(() => {
    openModal({
      id: "on-device-ai-settings",
      title: "실시간 정보 · 앱 설치 및 온디바이스 LLM",
      description:
        "실시간 수집 소스 현황, PWA 앱 설치 및 브라우저 로컬 AI 요약 설정입니다.",
      size: "md",
      content: (
        <OnDeviceAiModalBody
          activeSources={activeSources}
          updatedAtIso={updatedAtIso}
          isSyncing={isLoadingIntel}
          onSyncNow={() => fetchLiveIntel(true, false)}
          onBatchSummarizeVisible={handleBatchSummarizeVisible}
        />
      ),
    });
  }, [
    openModal,
    activeSources,
    updatedAtIso,
    isLoadingIntel,
    fetchLiveIntel,
    handleBatchSummarizeVisible,
  ]);

  const handleQuickInstallPwa = useCallback(async () => {
    const outcome = await triggerPwaInstallPrompt();
    if (outcome === "accepted") {
      showToast({
        title: "앱 설치 완료",
        description: "ATRC가 독립형 앱으로 설치되었습니다.",
        variant: "success",
      });
    } else if (outcome === "manual_guide_needed") {
      handleOpenAiModal();
    }
  }, [showToast, handleOpenAiModal]);

  const syncUrlForSection = useCallback((sec: HorizonSectionId) => {
    if (typeof window === "undefined") return;
    if (sec === "x-feed") {
      if (window.location.pathname !== "/x-feed" || window.location.search) {
        window.history.replaceState(null, "", "/x-feed");
      }
      return;
    }
    if (sec === "overview") {
      const params = new URLSearchParams(window.location.search);
      params.delete("section");
      const qs = params.toString();
      const target = qs ? `/?${qs}` : "/";
      if (`${window.location.pathname}${window.location.search}` !== target) {
        window.history.replaceState(null, "", target);
      }
      return;
    }
    const target = `/?section=${sec}`;
    if (`${window.location.pathname}${window.location.search}` !== target) {
      window.history.replaceState(null, "", target);
    }
  }, []);

  const handleSelectSection = useCallback(
    (sectionId: string) => {
      if (
        sectionId === "overview" ||
        sectionId === "signals" ||
        sectionId === "x-feed" ||
        sectionId === "models" ||
        sectionId === "macro" ||
        sectionId === "more"
      ) {
        if (sectionId !== activeSection) {
          setSectionHistory((prev) => [...prev.slice(-19), activeSection]);
        }
        setActiveSection(sectionId);
        syncUrlForSection(sectionId);
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    },
    [activeSection, syncUrlForSection]
  );

  const openMoreTab = useCallback(
    (tab: AllMenuTab) => {
      setAllMenuTab(tab);
      handleSelectSection("more");
    },
    [handleSelectSection]
  );

  const canGoBack = sectionHistory.length > 0 || hasBrowserBack;

  const handleGoBack = useCallback(() => {
    if (sectionHistory.length > 0) {
      const prevSection = sectionHistory[sectionHistory.length - 1]!;
      setSectionHistory((prev) => prev.slice(0, -1));
      setActiveSection(prevSection);
      syncUrlForSection(prevSection);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      return;
    }
    if (hasBrowserBack && typeof window !== "undefined") {
      window.history.back();
    }
  }, [sectionHistory, hasBrowserBack, syncUrlForSection]);

  const handleOpenShortcutsModal = useCallback(() => {
    openModal({
      id: "keyboard-shortcuts-guide",
      title: "키보드 단축키 안내",
      description:
        "데스크톱 및 외장 키보드 환경에서 관측소 전 영역을 빠르게 오가는 단축키입니다.",
      size: "sm",
      content: (
        <div className="divide-y divide-base-content/10 border-y border-base-content/10 text-xs">
          {[
            { label: "통합 검색 · 커맨드 메뉴 열기", keys: ["⌘K", "/"] },
            { label: "관측 요약(홈) 섹션 이동", keys: ["1"] },
            { label: "실시간 시그널 섹션 이동", keys: ["2"] },
            { label: "인물 X 피드 섹션 이동", keys: ["3"] },
            { label: "프론티어 지능 · 랩 스코어보드 이동", keys: ["4"] },
            { label: "거시 · 미래 · 직군 노출 진단 이동", keys: ["5"] },
            { label: "전체보기 · 도구 보관함 이동", keys: ["6"] },
            { label: "실시간 관측 피드 강제 동기화", keys: ["R"] },
            { label: "키보드 단축키 안내 열기", keys: ["?"] },
            { label: "열린 검색·모달 닫기", keys: ["ESC"] },
          ].map((row) => (
            <div
              key={row.label}
              className="py-2.5 flex items-center justify-between gap-3"
            >
              <span className="text-base-content/85">{row.label}</span>
              <span className="flex items-center gap-1 shrink-0">
                {row.keys.map((k) => (
                  <Kbd key={k} keys={[k]} />
                ))}
              </span>
            </div>
          ))}
        </div>
      ),
    });
  }, [openModal]);

  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typeof document === "undefined") {
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      const isEditable =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(active?.isContentEditable);
      if (
        isEditable ||
        document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')
      ) {
        return;
      }

      const keyMap: Record<string, HorizonSectionId> = {
        "1": "overview",
        "2": "signals",
        "3": "x-feed",
        "4": "models",
        "5": "macro",
        "6": "more",
      };
      const targetSec = keyMap[e.key];
      if (targetSec) {
        e.preventDefault();
        handleSelectSection(targetSec);
        return;
      }

      if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        void fetchLiveIntel(true, false);
        return;
      }

      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        e.preventDefault();
        handleOpenShortcutsModal();
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [handleSelectSection, fetchLiveIntel, handleOpenShortcutsModal]);

  const commandItems: CommandMenuItem[] = useMemo(() => {
    const baseCommands: CommandMenuItem[] = [
      {
        id: "nav-overview",
        title: "관측 요약(홈)으로 이동",
        category: "화면 이동",
        icon: <IconGrid className="w-4 h-4" />,
        keywords: ["home", "overview", "agi", "rsi", "시계", "요약"],
        onSelect: () => handleSelectSection("overview"),
      },
      {
        id: "nav-signals",
        title: "실시간 검증 시그널 열기",
        category: "화면 이동",
        icon: <IconCompass className="w-4 h-4" />,
        keywords: ["signals", "arxiv", "openai", "deepmind", "시그널", "뉴스"],
        onSelect: () => handleSelectSection("signals"),
      },
      {
        id: "nav-x-feed",
        title: "주요 인물 X(트위터) 모아보기 열기",
        category: "화면 이동",
        icon: <IconUser className="w-4 h-4" />,
        keywords: ["x", "twitter", "트위터", "인물", "bluesky", "커스텀"],
        onSelect: () => handleSelectSection("x-feed"),
      },
      {
        id: "nav-models",
        title: "프론티어 지능 · 7대 AI 랩 스코어보드 열기",
        category: "화면 이동",
        icon: <IconLayers className="w-4 h-4" />,
        keywords: ["models", "metr", "arc", "pareto", "openrouter", "lab", "모델", "벤치마크", "스코어보드"],
        onSelect: () => handleSelectSection("models"),
      },
      {
        id: "nav-macro",
        title: "거시 · 학습 전력 계산기 · 직군별 AI 노출 진단기 열기",
        category: "화면 이동",
        icon: <IconChart className="w-4 h-4" />,
        keywords: ["macro", "ubi", "employment", "compute", "energy", "career", "role", "거시", "고용", "전력", "계산기", "직군", "직업"],
        onSelect: () => handleSelectSection("macro"),
      },
      {
        id: "nav-saved",
        title: "통합 저장함 열기 (시그널 · X · 모델)",
        category: "전체보기 · 도구",
        icon: <IconBookmark className="w-4 h-4" />,
        keywords: ["saved", "bookmark", "저장함", "북마크", "보관함"],
        onSelect: () => openMoreTab("saved"),
      },
      {
        id: "nav-briefing",
        title: "오늘의 AI 브리핑 리포트 생성",
        category: "전체보기 · 도구",
        icon: <IconDocument className="w-4 h-4" />,
        keywords: ["briefing", "report", "markdown", "브리핑", "리포트", "복사"],
        onSelect: () => openMoreTab("briefing"),
      },
      {
        id: "nav-alerts-backup",
        title: "키워드 알림 · JSON 백업/복원 열기",
        category: "전체보기 · 도구",
        icon: <IconMenu className="w-4 h-4" />,
        keywords: ["alert", "notification", "backup", "json", "알림", "백업", "복원"],
        onSelect: () => openMoreTab("settings"),
      },
      {
        id: "nav-local-vs-cloud-roi",
        title: "로컬 GPU vs 클라우드 API 손익분기 계산기",
        category: "프론티어 지능 · 분석",
        icon: <IconSliders className="w-4 h-4" />,
        keywords: ["roi", "gpu", "mac studio", "h200", "rtx", "cloud", "로컬", "손익분기", "추론비용"],
        onSelect: () => {
          handleSelectSection("models");
          window.setTimeout(() => {
            document
              .getElementById("local-vs-cloud-roi")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 120);
        },
      },
      {
        id: "nav-opml-rss-export",
        title: "연구자 RSS OPML 내보내기",
        category: "인물 X 피드 · 도구",
        icon: <IconDownload className="w-4 h-4" />,
        keywords: ["opml", "rss", "atom", "feed", "구독", "내보내기", "연구자"],
        onSelect: () => handleSelectSection("x-feed"),
      },
      {
        id: "action-sync",
        title: "지금 실시간 피드 강제 동기화 (R)",
        category: "자동화 및 앱",
        icon: <IconArrowPath className="w-4 h-4" />,
        keywords: ["refresh", "sync", "동기화", "새로고침"],
        onSelect: () => {
          void fetchLiveIntel(true, false);
        },
      },
      {
        id: "action-shortcuts",
        title: "키보드 단축키 안내 (?)…",
        category: "자동화 및 앱",
        icon: <IconSliders className="w-4 h-4" />,
        keywords: ["keyboard", "shortcut", "단축키", "도움말"],
        onSelect: () => handleOpenShortcutsModal(),
      },
      {
        id: "action-pwa-install",
        title: "ATRC 앱 설치 (PWA)…",
        category: "자동화 및 앱",
        icon: <IconDownload className="w-4 h-4" />,
        keywords: ["pwa", "install", "설치", "앱"],
        onSelect: () => {
          void handleQuickInstallPwa();
        },
      },
      {
        id: "action-ondevice-ai",
        title: "온디바이스 LLM 요약 설정 열기…",
        category: "자동화 및 앱",
        icon: <IconSparkles className="w-4 h-4" />,
        keywords: ["llm", "webgpu", "ollama", "온디바이스", "요약"],
        onSelect: () => handleOpenAiModal(),
      },
    ];

    const signalSearchItems: CommandMenuItem[] = signals
      .slice(0, 30)
      .map((item) => ({
        id: `search-signal-${item.id}`,
        title: item.titleKo || item.titleOriginal,
        subtitle: `${item.sourceName} · ${item.signalGrade} · 시그널 필터링`,
        category: "실시간 시그널",
        icon: <IconExternalLink className="w-4 h-4" />,
        keywords: [
          item.sourceName,
          item.signalGrade,
          item.titleOriginal,
          item.summaryKo.slice(0, 80),
        ],
        searchOnly: true,
        onSelect: () => {
          setSectionSearchSeed({
            section: "signals",
            query: item.titleKo || item.titleOriginal,
            nonce: Date.now(),
          });
          handleSelectSection("signals");
        },
      }));

    const modelSearchItems: CommandMenuItem[] = liveModels
      .slice(0, 30)
      .map((m) => ({
        id: `search-model-${m.id}`,
        title: m.name,
        subtitle: `${m.provider} · 컨텍스트 ${Math.round(m.contextLength / 1000)}K · ${m.promptPricePerMillion}`,
        category: "프론티어 모델",
        icon: <IconLayers className="w-4 h-4" />,
        keywords: [m.provider, m.modality, m.id, m.isOpenWeight ? "open-weight" : "proprietary"],
        searchOnly: true,
        onSelect: () => {
          setSectionSearchSeed({
            section: "models",
            query: m.name,
            nonce: Date.now(),
          });
          handleSelectSection("models");
        },
      }));

    const labSearchItems: CommandMenuItem[] = LAB_SCOREBOARD.map((lab) => ({
      id: `search-lab-${lab.id}`,
      title: `${lab.labName} (${lab.openness})`,
      subtitle: `${lab.flagshipFocus} · ${lab.safetyFramework}`,
      category: "AI 연구 랩 스코어보드",
      icon: <IconLayers className="w-4 h-4" />,
      keywords: [lab.providerKey, lab.flagshipFocus, lab.safetyFramework, lab.strengthSummary],
      searchOnly: true,
      onSelect: () => {
        setSectionSearchSeed({
          section: "models",
          query: lab.providerKey,
          nonce: Date.now(),
        });
        handleSelectSection("models");
      },
    }));

    const influencerSearchItems: CommandMenuItem[] = INFLUENCER_ACCOUNTS.map(
      (acc) => ({
        id: `search-influencer-${acc.id}`,
        title: `${acc.displayName} (${acc.handle})`,
        subtitle: `${acc.tier}등급 · ${acc.affiliation}`,
        category: "인물 X 피드 (30인)",
        icon: <IconUser className="w-4 h-4" />,
        keywords: [
          acc.displayName,
          acc.handle,
          acc.affiliation,
          acc.signalTypes,
          `${acc.tier}등급`,
        ],
        searchOnly: true,
        onSelect: () => {
          setSectionSearchSeed({
            section: "x-feed",
            query: acc.displayName,
            nonce: Date.now(),
          });
          handleSelectSection("x-feed");
        },
      })
    );

    const benchmarkSearchItems: CommandMenuItem[] = CORE_BENCHMARKS.map(
      (b) => ({
        id: `search-bench-${b.id}`,
        title: `${b.name} — ${b.scorePercent.toFixed(1)}%`,
        subtitle: `${b.domain} · ${b.note}`,
        category: "핵심 벤치마크",
        icon: <IconChart className="w-4 h-4" />,
        keywords: [b.name, b.domain, b.note],
        searchOnly: true,
        onSelect: () => handleSelectSection("models"),
      })
    );

    return [
      ...baseCommands,
      ...labSearchItems,
      ...signalSearchItems,
      ...modelSearchItems,
      ...influencerSearchItems,
      ...benchmarkSearchItems,
    ];
  }, [
    handleSelectSection,
    openMoreTab,
    fetchLiveIntel,
    handleOpenShortcutsModal,
    handleQuickInstallPwa,
    handleOpenAiModal,
    signals,
    liveModels,
  ]);

  return (
    <AppShell
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
      title={pageTitle}
      subtitle={pageSubtitle}
      brandLabel="ATRC"
      sectionTitles={sections}
      sidebarItems={SIDEBAR_NAV_ITEMS}
      mobileTabs={MOBILE_TAB_ITEMS}
      activeMobileTabId={activeSection}
      hideSplitViewToggle
      hideAuthControls
      minimalHeader
      canGoBack={canGoBack}
      onGoBack={handleGoBack}
      onGoHome={() => handleSelectSection("overview")}
      isHomeActive={activeSection === "overview"}
      onOpenInfoModal={handleOpenAiModal}
      infoIndicatorActive={isLoadingIntel}
      commandItems={commandItems}
    >
      <div className="max-w-4xl mx-auto py-2 sm:py-5 space-y-14 sm:space-y-20">
        {activeSection === "overview" && (
          <>
            <SectionBoundary title="도달 예측 시계">
              <HeroMultiClock
                liveStats={liveStats}
                predictionMarkets={predictionMarkets}
                onNavigateSection={(sec) => handleSelectSection(sec)}
              />
            </SectionBoundary>

            {newSignalIds.size > 0 && (
              <div className="py-3.5 border-y border-base-content/12 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <p className="text-base-content">
                  <span className="font-mono font-bold text-primary">NEW</span>{" "}
                  마지막 방문 이후 신규 시그널{" "}
                  <strong className="font-mono tabular-nums">
                    {newSignalIds.size}건
                  </strong>
                  {newWatchlistCount > 0 ? (
                    <>
                      {" "}
                      · 관심 키워드 일치{" "}
                      <strong className="font-mono tabular-nums text-primary">
                        {newWatchlistCount}건
                      </strong>
                    </>
                  ) : null}
                </p>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => openMoreTab("briefing")}
                    className="min-h-11 px-1 font-semibold text-primary hover:underline underline-offset-4 pst-press"
                  >
                    브리핑 보기
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectSection("signals")}
                    className="min-h-11 px-1 font-semibold text-base-content/80 hover:text-base-content pst-press"
                  >
                    신규 시그널
                  </button>
                  <button
                    type="button"
                    onClick={handleMarkAllSignalsSeen}
                    className="min-h-11 px-1 font-semibold text-base-content/55 hover:text-base-content pst-press"
                  >
                    읽음 처리
                  </button>
                </div>
              </div>
            )}

            <SectionBoundary title="AI 지능 발전 속도 그래프">
              <IntelligenceVelocityChart
                compact
                onExploreModels={() => handleSelectSection("models")}
              />
            </SectionBoundary>

            <SectionBoundary title="4단계 임계 달성도 체크리스트">
              <MilestoneReadinessSection
                onNavigateModels={() => handleSelectSection("models")}
                onNavigateMacro={() => handleSelectSection("macro")}
              />
            </SectionBoundary>

            <SectionBoundary title="실시간 검증 시그널 요약">
              <SignalRadarColumn
                signals={signals}
                activeSources={activeSources}
                isLoading={isLoadingIntel}
                updatedAtIso={updatedAtIso}
                dailyDigestKo={dailyDigestKo}
                isGeneratingDigest={isGeneratingDigest}
                onGenerateDigest={handleGenerateDailyDigest}
                onRefreshLive={() => fetchLiveIntel(true, false)}
                onResummarizeItem={handleResummarizeItem}
                resummarizingId={resummarizingId}
                compactPreview
                onViewAllSignals={() => handleSelectSection("signals")}
                newSignalIds={newSignalIds}
                onMarkAllSeen={handleMarkAllSignalsSeen}
              />
            </SectionBoundary>

            <SectionBoundary title="프론티어 지능 요약">
              <FrontierModelsSection
                liveModels={liveModels}
                isLoading={isLoadingIntel}
                compactPreview
                onViewAllModels={() => handleSelectSection("models")}
              />
            </SectionBoundary>

            {streamingSlot}
          </>
        )}

        {activeSection === "signals" && (
          <SectionBoundary title="실시간 시그널">
            <SignalRadarColumn
              signals={signals}
              activeSources={activeSources}
              isLoading={isLoadingIntel}
              updatedAtIso={updatedAtIso}
              dailyDigestKo={dailyDigestKo}
              isGeneratingDigest={isGeneratingDigest}
              onGenerateDigest={handleGenerateDailyDigest}
              onRefreshLive={() => fetchLiveIntel(true, false)}
              onResummarizeItem={handleResummarizeItem}
              resummarizingId={resummarizingId}
              newSignalIds={newSignalIds}
              onMarkAllSeen={handleMarkAllSignalsSeen}
              initialSearchQuery={
                sectionSearchSeed?.section === "signals"
                  ? sectionSearchSeed.query
                  : undefined
              }
            />
          </SectionBoundary>
        )}

        {activeSection === "x-feed" && (
          <SectionBoundary title="인물 X 피드">
            <PersonalXFeedSection
              initialSearchQuery={
                sectionSearchSeed?.section === "x-feed"
                  ? sectionSearchSeed.query
                  : undefined
              }
            />
          </SectionBoundary>
        )}

        {activeSection === "models" && (
          <SectionBoundary title="프론티어 지능">
            <FrontierModelsSection
              liveModels={liveModels}
              isLoading={isLoadingIntel}
              initialModelQuery={
                sectionSearchSeed?.section === "models"
                  ? sectionSearchSeed.query
                  : undefined
              }
            />
          </SectionBoundary>
        )}

        {activeSection === "macro" && (
          <SectionBoundary title="거시 · 미래">
            <MacroFutureSection />
          </SectionBoundary>
        )}

        {activeSection === "more" && (
          <SectionBoundary title="전체보기 · 보관함">
            <AllMenuSection
              activeTab={allMenuTab}
              onTabChange={setAllMenuTab}
              signals={signals}
              predictionMarkets={predictionMarkets}
              dailyDigestKo={dailyDigestKo}
              newSignalIds={newSignalIds}
              isLoadingIntel={isLoadingIntel}
              isStandalonePwa={pwaState.isStandalone}
              onNavigateSection={(sec) => handleSelectSection(sec)}
              onOpenAiModal={handleOpenAiModal}
              onOpenShortcutsModal={handleOpenShortcutsModal}
              onInstallPwa={() => void handleQuickInstallPwa()}
              onForceRefresh={() => void fetchLiveIntel(true, false)}
            />
          </SectionBoundary>
        )}
      </div>
    </AppShell>
  );
}

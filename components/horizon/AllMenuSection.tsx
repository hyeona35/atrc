"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { LiveSignalItem, PredictionMarketItem } from "@/lib/server/liveIntel";
import {
  ATRC_STORE_EVENT,
  buildAtrcBackupPayload,
  generateMorningBriefingMarkdown,
  markSignalsAsSeen,
  parseAtrcBackupJson,
  readCustomFeeds,
  readHistoryLedger,
  readMyForecast,
  readNotificationPrefs,
  readSavedModels,
  readSavedSignals,
  readSavedSocialPosts,
  readWatchlistKeywords,
  removeSavedModelById,
  removeSavedSignalById,
  removeSavedSocialById,
  restoreAtrcBackupPayload,
  restoreSavedModel,
  restoreSavedSignal,
  restoreSavedSocialPost,
  setNotificationEnabled,
  writeWatchlistKeywords,
  type CustomFeedSource,
  type MyForecastState,
  type SavedModelSnapshot,
  type SavedSignalSnapshot,
  type SavedSocialSnapshot,
  type TelemetryHistoryEntry,
} from "@/lib/storage/atrcStore";
import { Button, EmptyState, Kbd, Switch, TextField } from "@/components/ui";
import {
  IconArrowPath,
  IconBellShield,
  IconBookmark,
  IconClipboard,
  IconDocument,
  IconDownload,
  IconExternalLink,
  IconPlus,
  IconSliders,
  IconSparkles,
  IconTrash,
  IconUploadCloud,
  IconXMark,
} from "@/components/ui/icons";
import { useModal, useToast } from "@/context/OverlayContext";
import { triggerHaptic } from "@/lib/haptics";
import { TelemetryHistorySection } from "./MilestoneReadinessSection";
import { SavedItemNoteEditor } from "./SavedItemNoteEditor";

export type AllMenuTab = "saved" | "briefing" | "alerts" | "settings";

export interface AllMenuSectionProps {
  activeTab: AllMenuTab;
  onTabChange: (tab: AllMenuTab) => void;
  signals: LiveSignalItem[];
  predictionMarkets: PredictionMarketItem[];
  dailyDigestKo?: string;
  newSignalIds: Set<string>;
  isLoadingIntel: boolean;
  isStandalonePwa: boolean;
  onNavigateSection: (sectionId: "overview" | "signals" | "x-feed" | "models" | "macro") => void;
  onOpenAiModal: () => void;
  onOpenShortcutsModal?: () => void;
  onInstallPwa: () => void;
  onForceRefresh: () => void;
}

type SavedFilter = "all" | "signals" | "social" | "models";

function formatContextShort(tokens: number): string {
  if (!tokens || tokens <= 0) return "-";
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  return `${Math.round(tokens / 1000)}K`;
}

export function AllMenuSection({
  activeTab,
  onTabChange,
  signals,
  predictionMarkets,
  dailyDigestKo,
  newSignalIds,
  isLoadingIntel,
  isStandalonePwa,
  onNavigateSection,
  onOpenAiModal,
  onOpenShortcutsModal,
  onInstallPwa,
  onForceRefresh,
}: AllMenuSectionProps) {
  const [savedFilter, setSavedFilter] = useState<SavedFilter>("all");
  const [savedSearch, setSavedSearch] = useState<string>("");
  const [savedTagFilter, setSavedTagFilter] = useState<string | null>(null);
  const [editingAnnotationKey, setEditingAnnotationKey] = useState<string | null>(
    null
  );
  const [savedSignals, setSavedSignals] = useState<SavedSignalSnapshot[]>([]);
  const [savedSocial, setSavedSocial] = useState<SavedSocialSnapshot[]>([]);
  const [savedModels, setSavedModels] = useState<SavedModelSnapshot[]>([]);
  const [customFeeds, setCustomFeeds] = useState<CustomFeedSource[]>([]);
  const [historyLedger, setHistoryLedger] = useState<TelemetryHistoryEntry[]>([]);
  const [myForecast, setMyForecast] = useState<MyForecastState>({});
  const [watchlistKeywords, setWatchlistKeywords] = useState<string[]>([]);
  const [watchlistInput, setWatchlistInput] = useState<string>("");
  const [notifEnabled, setNotifEnabled] = useState<boolean>(false);
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | "unsupported"
  >("default");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { openAlertDialog, openPrePermissionModal } = useModal();
  const { showToast } = useToast();

  useEffect(() => {
    const syncStore = () => {
      setSavedSignals(readSavedSignals());
      setSavedSocial(readSavedSocialPosts());
      setSavedModels(readSavedModels());
      setCustomFeeds(readCustomFeeds());
      setHistoryLedger(readHistoryLedger());
      setMyForecast(readMyForecast());
      setWatchlistKeywords(readWatchlistKeywords());
      setNotifEnabled(readNotificationPrefs().enabled);
      if (typeof window !== "undefined" && "Notification" in window) {
        setNotifPermission(Notification.permission);
      } else {
        setNotifPermission("unsupported");
      }
    };
    const t = window.setTimeout(syncStore, 0);
    window.addEventListener(ATRC_STORE_EVENT, syncStore);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(ATRC_STORE_EVENT, syncStore);
    };
  }, []);

  const totalSavedCount =
    savedSignals.length + savedSocial.length + savedModels.length;

  const allSavedTags = useMemo(() => {
    const counts = new Map<string, number>();
    const collect = (tags?: string[]) => {
      for (const t of tags ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    };
    savedSignals.forEach((s) => collect(s.userTags));
    savedSocial.forEach((p) => collect(p.userTags));
    savedModels.forEach((m) => collect(m.userTags));
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([tag, count]) => ({ tag, count }));
  }, [savedSignals, savedSocial, savedModels]);

  const filteredSavedSignals = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    return savedSignals.filter((item) => {
      if (savedTagFilter && !(item.userTags ?? []).includes(savedTagFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        item.titleKo.toLowerCase().includes(q) ||
        item.summaryKo.toLowerCase().includes(q) ||
        item.sourceName.toLowerCase().includes(q) ||
        (item.userNote?.toLowerCase().includes(q) ?? false) ||
        (item.userTags?.some((t) => t.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [savedSignals, savedSearch, savedTagFilter]);

  const filteredSavedSocial = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    return savedSocial.filter((post) => {
      if (savedTagFilter && !(post.userTags ?? []).includes(savedTagFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        post.authorName.toLowerCase().includes(q) ||
        post.handle.toLowerCase().includes(q) ||
        post.summaryKo.toLowerCase().includes(q) ||
        (post.userNote?.toLowerCase().includes(q) ?? false) ||
        (post.userTags?.some((t) => t.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [savedSocial, savedSearch, savedTagFilter]);

  const filteredSavedModels = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    return savedModels.filter((model) => {
      if (savedTagFilter && !(model.userTags ?? []).includes(savedTagFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        model.name.toLowerCase().includes(q) ||
        model.provider.toLowerCase().includes(q) ||
        (model.userNote?.toLowerCase().includes(q) ?? false) ||
        (model.userTags?.some((t) => t.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [savedModels, savedSearch, savedTagFilter]);

  const filteredSavedTotal =
    filteredSavedSignals.length +
    filteredSavedSocial.length +
    filteredSavedModels.length;

  const briefingMarkdown = useMemo(
    () =>
      generateMorningBriefingMarkdown({
        signals,
        predictionMarkets,
        newSignalIds,
        myForecast,
        savedSignals,
        savedSocial,
        dailyDigestKo,
        historyLedger,
      }),
    [
      signals,
      predictionMarkets,
      newSignalIds,
      myForecast,
      savedSignals,
      savedSocial,
      dailyDigestKo,
      historyLedger,
    ]
  );

  const handleCopyBriefing = async () => {
    triggerHaptic("light");
    try {
      await navigator.clipboard.writeText(briefingMarkdown);
      showToast({
        title: "브리핑 리포트 복사 완료",
        description: "메신저·노션·블로그에 바로 붙여넣을 수 있습니다.",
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

  const handleDownloadBriefing = () => {
    triggerHaptic("light");
    const today = new Date().toISOString().slice(0, 10);
    const blob = new Blob([briefingMarkdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `atrc-briefing-${today}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast({
      title: "브리핑 파일 다운로드됨",
      description: `atrc-briefing-${today}.md 파일을 저장했습니다.`,
      variant: "success",
    });
  };

  const handleExportSavedMarkdown = () => {
    triggerHaptic("light");
    const today = new Date().toISOString().slice(0, 10);
    const lines = [
      `# ATRC 통합 저장함 (${today})`,
      "",
      `## 저장된 시그널 (${savedSignals.length}건)`,
      ...savedSignals.map((s) => {
        const tags = s.userTags?.length
          ? ` ${s.userTags.map((t) => `#${t}`).join(" ")}`
          : "";
        const noteLine = s.userNote ? `\n  - 메모: ${s.userNote}` : "";
        return `- **[${s.sourceName}]** ${s.titleKo}${tags}\n  - ${s.summaryKo}${noteLine}\n  - ${s.url}`;
      }),
      "",
      `## 저장된 X · 소셜 포스트 (${savedSocial.length}건)`,
      ...savedSocial.map((p) => {
        const tags = p.userTags?.length
          ? ` ${p.userTags.map((t) => `#${t}`).join(" ")}`
          : "";
        const noteLine = p.userNote ? `\n  - 메모: ${p.userNote}` : "";
        return `- **[${p.tier}] ${p.authorName} (${p.handle} · ${p.sourceLabel})**${tags}: ${p.summaryKo}${noteLine}\n  - ${p.url}`;
      }),
      "",
      `## 관심 프론티어 모델 (${savedModels.length}개)`,
      ...savedModels.map((m) => {
        const tags = m.userTags?.length
          ? ` ${m.userTags.map((t) => `#${t}`).join(" ")}`
          : "";
        const noteLine = m.userNote ? `\n  - 메모: ${m.userNote}` : "";
        return `- **${m.name}** (${m.provider})${tags} · 컨텍스트 ${formatContextShort(
          m.contextLength
        )} · 입력 ${m.promptPricePerMillion} / 출력 ${m.completionPricePerMillion}${noteLine}`;
      }),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `atrc-saved-hub-${today}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast({
      title: "통합 저장함 내보내기 완료",
      description: `${totalSavedCount}건의 저장 항목을 Markdown으로 내려받았습니다.`,
      variant: "success",
    });
  };

  const handleAddKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = watchlistInput.trim();
    if (cleaned.length < 2) return;
    if (
      watchlistKeywords.some((k) => k.toLowerCase() === cleaned.toLowerCase())
    ) {
      setWatchlistInput("");
      return;
    }
    triggerHaptic("selection");
    const next = [...watchlistKeywords, cleaned].slice(0, 20);
    writeWatchlistKeywords(next);
    setWatchlistInput("");
    showToast({
      title: "관심 키워드 추가됨",
      description: `'${cleaned}' 키워드 매칭 시 강조 및 알림 대상에 포함됩니다.`,
      variant: "success",
    });
  };

  const handleRemoveKeyword = (kw: string) => {
    triggerHaptic("light");
    const prevKeywords = [...watchlistKeywords];
    writeWatchlistKeywords(watchlistKeywords.filter((k) => k !== kw));
    showToast({
      title: `'${kw}' 키워드 삭제됨`,
      variant: "info",
      undoLabel: "실행 취소",
      onUndo: () => {
        writeWatchlistKeywords(prevKeywords);
      },
    });
  };

  const handleCopyCitation = async (text: string, label: string) => {
    triggerHaptic("light");
    try {
      await navigator.clipboard.writeText(text);
      showToast({
        title: "인용 복사 완료",
        description: `${label} 요약과 원문 링크를 복사했습니다.`,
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

  const handleToggleBrowserNotification = (wantEnable: boolean) => {
    if (!wantEnable) {
      triggerHaptic("selection");
      setNotificationEnabled(false);
      showToast({
        title: "브라우저 키워드 알림 꺼짐",
        description: "앱 내 신규 시그널 표시는 계속 유지됩니다.",
        variant: "info",
      });
      return;
    }

    if (typeof window === "undefined" || !("Notification" in window)) {
      showToast({
        title: "브라우저 알림 미지원",
        description:
          "현재 브라우저 환경에서는 데스크톱/웹 알림 API를 지원하지 않습니다.",
        variant: "warning",
      });
      return;
    }

    if (Notification.permission === "granted") {
      triggerHaptic("selection");
      setNotificationEnabled(true);
      showToast({
        title: "키워드 알림 활성화됨",
        description: "관심 키워드와 일치하는 신규 시그널 감지 시 알림을 보냅니다.",
        variant: "success",
      });
      return;
    }

    if (Notification.permission === "denied") {
      showToast({
        title: "브라우저 알림 권한이 차단됨",
        description:
          "브라우저 사이트 설정에서 알림 권한을 허용으로 변경한 뒤 다시 켜 주세요.",
        variant: "warning",
      });
      return;
    }

    openPrePermissionModal({
      title: "관심 키워드 포착 알림 안내",
      description:
        "등록한 관심 키워드(예: Opus, METR, ARC-AGI)와 일치하는 신규 검증 시그널이 동기화될 때 브라우저 알림으로 알려드립니다. 언제든 이 화면에서 끌 수 있습니다.",
      featurePurpose: "실시간 시그널 키워드 매칭 알림",
      buttonLabel: "계속",
      onContinue: async () => {
        const perm = await Notification.requestPermission();
        setNotifPermission(perm);
        if (perm === "granted") {
          setNotificationEnabled(true);
          showToast({
            title: "브라우저 알림 허용 완료",
            description: "관심 키워드 매칭 시 새 시그널을 알려드립니다.",
            variant: "success",
          });
        } else {
          setNotificationEnabled(false);
          showToast({
            title: "알림 권한이 허용되지 않았습니다",
            description: "앱 내 방문 후 신규 감지 표시는 계속 이용할 수 있습니다.",
            variant: "info",
          });
        }
      },
    });
  };

  const handleSendTestNotification = () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    triggerHaptic("light");
    try {
      new Notification("ATRC 관측소 알림 테스트", {
        body: `현재 관심 키워드 ${watchlistKeywords.length}개를 실시간 감시 중입니다.`,
        icon: "/icon-192.png",
        tag: "atrc-test-notification",
      });
    } catch {
      showToast({
        title: "테스트 알림 전송 실패",
        description: "모바일 환경에서는 OS 알림 설정을 확인해 주세요.",
        variant: "warning",
      });
    }
  };

  const handleExportJsonBackup = () => {
    triggerHaptic("light");
    const payload = buildAtrcBackupPayload();
    const today = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `atrc-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast({
      title: "설정 JSON 백업 완료",
      description: `저장함 ${totalSavedCount}건 · 커스텀 피드 ${customFeeds.length}건 · 내 예측이 백업되었습니다.`,
      variant: "success",
    });
  };

  const handleImportFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 1_000_000) {
      showToast({
        title: "파일 크기 초과",
        description: "1MB 이하의 ATRC JSON 백업 파일만 불러올 수 있습니다.",
        variant: "warning",
      });
      return;
    }

    const rawText = await file.text();
    const parsed = parseAtrcBackupJson(rawText);
    if (!parsed.ok || !parsed.payload) {
      showToast({
        title: "백업 파일 검증 실패",
        description: parsed.error ?? "유효한 ATRC 백업 파일이 아닙니다.",
        variant: "warning",
      });
      return;
    }

    const backup = parsed.payload;
    const restoredTotal =
      backup.savedSignals.length +
      backup.savedSocial.length +
      backup.savedModels.length;

    openAlertDialog({
      title: "백업 파일로 개인 설정을 복원하시겠습니까?",
      description: `저장함 ${restoredTotal}건, 커스텀 피드 ${backup.customFeeds.length}건, 관심 키워드 ${backup.watchlistKeywords.length}개 및 내 예측 기록으로 현재 브라우저 설정이 교체됩니다.`,
      actionVerb: "복원",
      onAction: () => {
        restoreAtrcBackupPayload(backup);
        showToast({
          title: "설정 복원 완료",
          description: "백업 파일의 모든 개인화 항목을 복원했습니다.",
          variant: "success",
        });
      },
    });
  };

  return (
    <section aria-labelledby="all-menu-heading" className="space-y-8">
      {/* Header */}
      <div className="space-y-1">
        <h2
          id="all-menu-heading"
          className="text-xl sm:text-2xl font-extrabold tracking-tight text-base-content"
        >
          전체보기 · 도구 및 보관함
        </h2>
        <p
          className="text-sm leading-relaxed"
          style={{ color: "var(--label-secondary)" }}
        >
          통합 저장함, 오늘의 브리핑 리포트, 키워드 알림, JSON 백업 및 앱 설정을 한곳에서 관리합니다.
        </p>
      </div>

      {/* Editorial Underline Tabs */}
      <div
        role="tablist"
        aria-label="전체보기 하위 메뉴"
        className="flex flex-wrap items-center gap-5 border-b border-base-content/10"
      >
        {(
          [
            { id: "saved" as const, label: "통합 저장함", count: totalSavedCount },
            { id: "briefing" as const, label: "브리핑 리포트" },
            {
              id: "alerts" as const,
              label: "알림 · 키워드",
              count: newSignalIds.size > 0 ? newSignalIds.size : undefined,
            },
            { id: "settings" as const, label: "백업 · 앱 설정" },
          ]
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                triggerHaptic("selection");
                onTabChange(tab.id);
              }}
              className={`min-h-11 -mb-px pb-1 border-b-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors pst-press ${
                active
                  ? "border-primary text-base-content"
                  : "border-transparent text-base-content/60 hover:text-base-content"
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span className="font-mono tabular-nums text-xs text-primary">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Unified Saved Hub */}
      {activeTab === "saved" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="저장 항목 유형 필터"
              className="flex flex-wrap items-center gap-4 text-xs"
            >
              {(
                [
                  { id: "all" as const, label: `전체 ${totalSavedCount}` },
                  {
                    id: "signals" as const,
                    label: `시그널 ${savedSignals.length}`,
                  },
                  {
                    id: "social" as const,
                    label: `X · 소셜 ${savedSocial.length}`,
                  },
                  { id: "models" as const, label: `모델 ${savedModels.length}` },
                ]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={savedFilter === f.id}
                  onClick={() => {
                    triggerHaptic("selection");
                    setSavedFilter(f.id);
                  }}
                  className={`min-h-11 px-1 font-semibold transition-colors pst-press ${
                    savedFilter === f.id
                      ? "text-primary underline underline-offset-4"
                      : "text-base-content/65 hover:text-base-content"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {totalSavedCount > 0 && (
              <button
                type="button"
                onClick={handleExportSavedMarkdown}
                className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
              >
                <IconDownload className="w-3.5 h-3.5" />
                <span>Markdown 내보내기</span>
              </button>
            )}
          </div>

          {totalSavedCount === 0 ? (
            <EmptyState
              title="저장된 항목이 없습니다"
              description="실시간 시그널, 인물 X 피드 또는 프론티어 모델 목록에서 북마크 아이콘을 눌러 보관해 보세요."
            />
          ) : (
            <div className="space-y-5">
              {/* Saved Hub Search & Tag Filter */}
              <div className="space-y-2.5">
                <TextField
                  id="saved-hub-search"
                  label="저장함 검색 (제목 · 메모 · 태그)"
                  value={savedSearch}
                  onChange={setSavedSearch}
                  inputMode="search"
                  placeholder="키워드, 메모 내용 또는 태그로 필터링"
                />

                {allSavedTags.length > 0 && (
                  <div
                    role="group"
                    aria-label="저장함 태그 필터"
                    className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    <button
                      type="button"
                      aria-pressed={savedTagFilter === null}
                      onClick={() => {
                        triggerHaptic("selection");
                        setSavedTagFilter(null);
                      }}
                      className={`shrink-0 whitespace-nowrap min-h-11 px-2 text-xs font-semibold border-b-2 transition-colors pst-press cursor-pointer ${
                        savedTagFilter === null
                          ? "border-primary text-base-content"
                          : "border-transparent text-base-content/60 hover:text-base-content"
                      }`}
                    >
                      전체 태그
                    </button>
                    {allSavedTags.map(({ tag, count }) => {
                      const active = savedTagFilter === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            triggerHaptic("selection");
                            setSavedTagFilter((prev) =>
                              prev === tag ? null : tag
                            );
                          }}
                          className={`shrink-0 whitespace-nowrap min-h-11 px-2 text-xs font-mono font-semibold border-b-2 transition-colors pst-press cursor-pointer ${
                            active
                              ? "border-primary text-primary"
                              : "border-transparent text-base-content/65 hover:text-base-content"
                          }`}
                        >
                          #{tag} ({count})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {filteredSavedTotal === 0 ? (
                <EmptyState
                  title="일치하는 저장 항목이 없습니다"
                  description="검색어나 태그 필터를 해제하면 보관 중인 전체 항목을 확인할 수 있습니다."
                />
              ) : (
                <div className="space-y-6">
                  {(savedFilter === "all" || savedFilter === "signals") &&
                    filteredSavedSignals.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60 px-1">
                          저장된 시그널 ({filteredSavedSignals.length})
                        </h3>
                        <div className="divide-y divide-base-content/10 border-y border-base-content/10">
                          {filteredSavedSignals.map((item) => {
                            const editKey = `signal:${item.id}`;
                            const isEditing = editingAnnotationKey === editKey;
                            return (
                              <div key={item.id} className="py-4">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="space-y-1 min-w-0">
                                    <p
                                      className="text-xs font-mono"
                                      style={{ color: "var(--label-secondary)" }}
                                    >
                                      {item.sourceName} · {item.signalGrade}
                                    </p>
                                    <p className="text-sm font-bold text-base-content leading-snug">
                                      {item.titleKo}
                                    </p>
                                    <p
                                      className="text-xs leading-relaxed line-clamp-2"
                                      style={{ color: "var(--label-secondary)" }}
                                    >
                                      {item.summaryKo}
                                    </p>
                                    {item.userTags && item.userTags.length > 0 && (
                                      <p className="text-[11px] font-mono text-primary pt-0.5">
                                        {item.userTags.map((t) => `#${t}`).join("  ")}
                                      </p>
                                    )}
                                    {item.userNote && (
                                      <p className="text-xs text-base-content/85 border-s-2 border-primary/50 ps-2.5 mt-1.5 leading-relaxed">
                                        {item.userNote}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-expanded={isEditing}
                                      aria-label="메모 및 태그 편집"
                                      title="메모 · 태그"
                                      onClick={() => {
                                        triggerHaptic("light");
                                        setEditingAnnotationKey((prev) =>
                                          prev === editKey ? null : editKey
                                        );
                                      }}
                                      className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl transition-colors pst-press cursor-pointer ${
                                        isEditing || item.userNote || item.userTags?.length
                                          ? "text-primary bg-primary/10"
                                          : "text-base-content/75 hover:text-base-content hover:bg-base-content/5"
                                      }`}
                                    >
                                      <IconDocument className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="요약 복사"
                                      title="요약 복사"
                                      onClick={() =>
                                        void handleCopyCitation(
                                          `**[${item.sourceName}] ${item.titleKo}**\n> ${item.summaryKo}${item.userNote ? `\n- 메모: ${item.userNote}` : ""}\n- 원문: ${item.url}`,
                                          item.sourceName
                                        )
                                      }
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
                                    >
                                      <IconClipboard className="w-4 h-4" />
                                    </button>
                                    <a
                                      href={item.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label="원문 열기"
                                      title="원문 열기"
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
                                    >
                                      <IconExternalLink className="w-4 h-4" />
                                    </a>
                                    <button
                                      type="button"
                                      aria-label="저장 해제"
                                      title="저장 해제"
                                      onClick={() => {
                                        triggerHaptic("light");
                                        removeSavedSignalById(item.id);
                                        showToast({
                                          title: "저장된 시그널 해제됨",
                                          description: item.titleKo,
                                          variant: "info",
                                          undoLabel: "실행 취소",
                                          onUndo: () => restoreSavedSignal(item),
                                        });
                                      }}
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/60 hover:text-error hover:bg-error/10 pst-press"
                                    >
                                      <IconTrash className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <SavedItemNoteEditor
                                    kind="signal"
                                    id={item.id}
                                    initialNote={item.userNote}
                                    initialTags={item.userTags}
                                    onSaved={() => {
                                      setEditingAnnotationKey(null);
                                      showToast({
                                        title: "연구 메모 저장됨",
                                        variant: "success",
                                      });
                                    }}
                                    onClose={() => setEditingAnnotationKey(null)}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {(savedFilter === "all" || savedFilter === "social") &&
                    filteredSavedSocial.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60 px-1">
                          저장된 X · 소셜 포스트 ({filteredSavedSocial.length})
                        </h3>
                        <div className="divide-y divide-base-content/10 border-y border-base-content/10">
                          {filteredSavedSocial.map((post) => {
                            const editKey = `social:${post.id}`;
                            const isEditing = editingAnnotationKey === editKey;
                            return (
                              <div key={post.id} className="py-4">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="space-y-1 min-w-0">
                                    <p className="text-xs">
                                      <span className="font-mono font-bold text-accent-primary">
                                        [{post.tier}]
                                      </span>{" "}
                                      <span className="font-bold text-base-content">
                                        {post.authorName}
                                      </span>{" "}
                                      <span
                                        className="font-mono"
                                        style={{ color: "var(--label-secondary)" }}
                                      >
                                        {post.handle} · {post.sourceLabel}
                                      </span>
                                    </p>
                                    <p className="text-sm text-base-content leading-relaxed">
                                      {post.summaryKo}
                                    </p>
                                    {post.userTags && post.userTags.length > 0 && (
                                      <p className="text-[11px] font-mono text-primary pt-0.5">
                                        {post.userTags.map((t) => `#${t}`).join("  ")}
                                      </p>
                                    )}
                                    {post.userNote && (
                                      <p className="text-xs text-base-content/85 border-s-2 border-primary/50 ps-2.5 mt-1.5 leading-relaxed">
                                        {post.userNote}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-expanded={isEditing}
                                      aria-label="메모 및 태그 편집"
                                      title="메모 · 태그"
                                      onClick={() => {
                                        triggerHaptic("light");
                                        setEditingAnnotationKey((prev) =>
                                          prev === editKey ? null : editKey
                                        );
                                      }}
                                      className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl transition-colors pst-press cursor-pointer ${
                                        isEditing || post.userNote || post.userTags?.length
                                          ? "text-primary bg-primary/10"
                                          : "text-base-content/75 hover:text-base-content hover:bg-base-content/5"
                                      }`}
                                    >
                                      <IconDocument className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="요약 복사"
                                      title="요약 복사"
                                      onClick={() =>
                                        void handleCopyCitation(
                                          `[${post.tier}] ${post.authorName} (${post.handle}) · ${post.sourceLabel}\n${post.summaryKo}${post.userNote ? `\n메모: ${post.userNote}` : ""}\n${post.url}`,
                                          post.authorName
                                        )
                                      }
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
                                    >
                                      <IconClipboard className="w-4 h-4" />
                                    </button>
                                    <a
                                      href={post.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label="포스트 원문 열기"
                                      title="포스트 원문 열기"
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
                                    >
                                      <IconExternalLink className="w-4 h-4" />
                                    </a>
                                    <button
                                      type="button"
                                      aria-label="저장 해제"
                                      title="저장 해제"
                                      onClick={() => {
                                        triggerHaptic("light");
                                        removeSavedSocialById(post.id);
                                        showToast({
                                          title: "저장된 포스트 해제됨",
                                          description: `${post.authorName} (${post.handle})`,
                                          variant: "info",
                                          undoLabel: "실행 취소",
                                          onUndo: () => restoreSavedSocialPost(post),
                                        });
                                      }}
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/60 hover:text-error hover:bg-error/10 pst-press"
                                    >
                                      <IconTrash className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <SavedItemNoteEditor
                                    kind="social"
                                    id={post.id}
                                    initialNote={post.userNote}
                                    initialTags={post.userTags}
                                    onSaved={() => {
                                      setEditingAnnotationKey(null);
                                      showToast({
                                        title: "연구 메모 저장됨",
                                        variant: "success",
                                      });
                                    }}
                                    onClose={() => setEditingAnnotationKey(null)}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {(savedFilter === "all" || savedFilter === "models") &&
                    filteredSavedModels.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60 px-1">
                          관심 프론티어 모델 ({filteredSavedModels.length})
                        </h3>
                        <div className="divide-y divide-base-content/10 border-y border-base-content/10">
                          {filteredSavedModels.map((model) => {
                            const editKey = `model:${model.id}`;
                            const isEditing = editingAnnotationKey === editKey;
                            return (
                              <div key={model.id} className="py-3.5">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 space-y-0.5">
                                    <p className="text-sm font-bold text-base-content truncate">
                                      {model.name}
                                    </p>
                                    <p
                                      className="text-xs font-mono tabular-nums"
                                      style={{ color: "var(--label-secondary)" }}
                                    >
                                      {model.provider} · 컨텍스트{" "}
                                      {formatContextShort(model.contextLength)} · 입력{" "}
                                      {model.promptPricePerMillion} / 출력{" "}
                                      {model.completionPricePerMillion}
                                    </p>
                                    {model.userTags && model.userTags.length > 0 && (
                                      <p className="text-[11px] font-mono text-primary pt-0.5">
                                        {model.userTags.map((t) => `#${t}`).join("  ")}
                                      </p>
                                    )}
                                    {model.userNote && (
                                      <p className="text-xs text-base-content/85 border-s-2 border-primary/50 ps-2.5 mt-1.5 leading-relaxed">
                                        {model.userNote}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-expanded={isEditing}
                                      aria-label="모델 메모 및 태그 편집"
                                      title="메모 · 태그"
                                      onClick={() => {
                                        triggerHaptic("light");
                                        setEditingAnnotationKey((prev) =>
                                          prev === editKey ? null : editKey
                                        );
                                      }}
                                      className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl transition-colors pst-press cursor-pointer ${
                                        isEditing || model.userNote || model.userTags?.length
                                          ? "text-primary bg-primary/10"
                                          : "text-base-content/75 hover:text-base-content hover:bg-base-content/5"
                                      }`}
                                    >
                                      <IconDocument className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="관심 모델 해제"
                                      title="관심 모델 해제"
                                      onClick={() => {
                                        triggerHaptic("light");
                                        removeSavedModelById(model.id);
                                        showToast({
                                          title: "관심 모델 해제됨",
                                          description: model.name,
                                          variant: "info",
                                          undoLabel: "실행 취소",
                                          onUndo: () => restoreSavedModel(model),
                                        });
                                      }}
                                      className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl text-base-content/60 hover:text-error hover:bg-error/10 shrink-0 pst-press"
                                    >
                                      <IconTrash className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <SavedItemNoteEditor
                                    kind="model"
                                    id={model.id}
                                    initialNote={model.userNote}
                                    initialTags={model.userTags}
                                    onSaved={() => {
                                      setEditingAnnotationKey(null);
                                      showToast({
                                        title: "연구 메모 저장됨",
                                        variant: "success",
                                      });
                                    }}
                                    onClose={() => setEditingAnnotationKey(null)}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Morning Briefing Report Generator */}
      {activeTab === "briefing" && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-base-content">
                오늘의 AI 특이점 브리핑 리포트
              </h3>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--label-secondary)" }}
              >
                도달 기준선, 내 예측 비교, 방문 이후 신규 시그널, Polymarket 합의 확률 및 저장함 발췌를 한 번에 마크다운 브리핑으로 정리합니다.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<IconClipboard className="w-4 h-4" />}
                onClick={() => void handleCopyBriefing()}
              >
                브리핑 복사
              </Button>
              <button
                type="button"
                aria-label="마크다운 브리핑 다운로드"
                title=".md 파일 다운로드"
                onClick={handleDownloadBriefing}
                className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
              >
                <IconDownload className="w-4 h-4" />
              </button>
            </div>
          </div>

          <pre className="p-5 sm:p-6 border-y border-base-content/12 bg-base-200/30 text-xs sm:text-[13px] leading-relaxed font-mono whitespace-pre-wrap break-words text-base-content/90 overflow-x-auto">
            {briefingMarkdown}
          </pre>

          <TelemetryHistorySection historyLedger={historyLedger} />
        </div>
      )}

      {/* TAB 3: Visit Delta & Watchlist Alerts */}
      {activeTab === "alerts" && (
        <div className="space-y-8">
          {/* Visit Delta Strip */}
          <div className="py-4 border-y border-base-content/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm font-bold text-base-content">
                {newSignalIds.size > 0
                  ? `마지막 방문 이후 신규 시그널 ${newSignalIds.size}건 감지됨`
                  : "현재 모든 최신 시그널을 확인했습니다"}
              </p>
              <p
                className="text-xs"
                style={{ color: "var(--label-secondary)" }}
              >
                실시간 시그널 탭에서 신규 항목을 바로 필터링하거나 모두 읽음 처리할 수 있습니다.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {newSignalIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    markSignalsAsSeen(signals.map((s) => s.id));
                    showToast({
                      title: "모두 읽음 처리됨",
                      description: "다음 방문 시 새로 들어온 시그널만 다시 집계합니다.",
                      variant: "info",
                    });
                  }}
                  className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
                >
                  모두 읽음 처리
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateSection("signals")}
                className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold border border-primary/35 text-primary hover:bg-primary/5 pst-press"
              >
                시그널 보러 가기
              </button>
            </div>
          </div>

          {/* Browser Notification API Control */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <IconBellShield className="w-4 h-4 text-accent-primary" />
                  <h3 className="text-sm font-bold text-base-content">
                    관심 키워드 브라우저 알림
                  </h3>
                </div>
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: "var(--label-secondary)" }}
                >
                  관측소가 열려 있거나 주기 동기화될 때 관심 키워드와 일치하는 신규 시그널이 포착되면 OS 알림을 표시합니다.
                  {notifPermission === "denied"
                    ? " (현재 브라우저에서 차단됨)"
                    : notifPermission === "unsupported"
                      ? " (현재 브라우저 미지원)"
                      : ""}
                </p>
              </div>
              <Switch
                label="키워드 알림"
                checked={notifEnabled && notifPermission === "granted"}
                onChange={handleToggleBrowserNotification}
              />
            </div>

            {notifEnabled && notifPermission === "granted" && (
              <div>
                <button
                  type="button"
                  onClick={handleSendTestNotification}
                  className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
                >
                  테스트 알림 보내기
                </button>
              </div>
            )}
          </div>

          {/* Watchlist Keyword Manager */}
          <div className="space-y-4 pt-2 border-t border-base-content/10">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-base-content">
                관심 키워드 목록 ({watchlistKeywords.length}/20)
              </h3>
              <p
                className="text-xs"
                style={{ color: "var(--label-secondary)" }}
              >
                실시간 시그널 탭의 관심 키워드 필터 및 브라우저 알림에 공통으로 적용됩니다.
              </p>
            </div>

            <form
              onSubmit={handleAddKeyword}
              className="flex items-end gap-2 max-w-md"
            >
              <div className="flex-1">
                <TextField
                  id="all-menu-watchlist-input"
                  label="새 관심 키워드"
                  value={watchlistInput}
                  onChange={setWatchlistInput}
                  placeholder="예: DeepSeek, Gemini, SWE-Bench, HBM4"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                leadingIcon={<IconPlus className="w-4 h-4" />}
                disabled={watchlistInput.trim().length < 2}
              >
                추가
              </Button>
            </form>

            {watchlistKeywords.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
                {watchlistKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1.5 text-xs font-mono text-base-content border-b border-base-content/20 pb-0.5"
                  >
                    <span>#{kw}</span>
                    <button
                      type="button"
                      aria-label={`${kw} 키워드 삭제`}
                      onClick={() => handleRemoveKeyword(kw)}
                      className="min-w-11 min-h-11 inline-flex items-center justify-center text-base-content/55 hover:text-error pst-press"
                    >
                      <IconXMark className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: JSON Backup & App Settings */}
      {activeTab === "settings" && (
        <div className="space-y-8">
          {/* JSON Backup & Restore */}
          <div className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-base-content">
                개인 설정 백업 · 복원 (JSON)
              </h3>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--label-secondary)" }}
              >
                별도 로그인 없이 저장함({totalSavedCount}건), 커스텀 피드({customFeeds.length}건), 관심 키워드({watchlistKeywords.length}개), 관측 이력({historyLedger.length}건) 및 내 예측 기록을 JSON 파일로 내보내 다른 기기나 브라우저에서 그대로 복원할 수 있습니다.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<IconDownload className="w-4 h-4" />}
                onClick={handleExportJsonBackup}
              >
                JSON 백업 내보내기
              </Button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  fileInputRef.current?.click();
                }}
                className="min-h-11 px-4 rounded-2xl text-xs font-semibold inline-flex items-center gap-2 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
              >
                <IconUploadCloud className="w-4 h-4" />
                <span>백업 파일 불러오기…</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportFileSelected(e)}
                className="sr-only"
                aria-label="ATRC JSON 백업 파일 선택"
              />
            </div>
          </div>

          {/* App Tools (Moved out of Top Bar for Minimalism) */}
          <div className="space-y-2 pt-4 border-t border-base-content/10">
            <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60">
              관측소 앱 도구
            </h3>
            <div className="divide-y divide-base-content/10 border-y border-base-content/10">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("selection");
                  onOpenAiModal();
                }}
                className="w-full min-h-14 py-3 flex items-center justify-between gap-3 text-start hover:bg-base-content/[0.025] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <IconSparkles className="w-4 h-4 text-accent-primary shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-base-content">
                      온디바이스 AI 요약 설정…
                    </p>
                    <p
                      className="text-xs"
                      style={{ color: "var(--label-secondary)" }}
                    >
                      Chrome 내장 AI · WebGPU · 로컬 Ollama 요약 엔진 구성
                    </p>
                  </div>
                </div>
              </button>

              {onOpenShortcutsModal && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    onOpenShortcutsModal();
                  }}
                  className="w-full min-h-14 py-3 flex items-center justify-between gap-3 text-start hover:bg-base-content/[0.025] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <IconSliders className="w-4 h-4 text-base-content/80 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-base-content">
                        키보드 단축키 안내…
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        통합 검색(/), 섹션 전환(1~6), 실시간 동기화(R) 안내
                      </p>
                    </div>
                  </div>
                  <Kbd keys={["?"]} className="shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onForceRefresh();
                }}
                className="w-full min-h-14 py-3 flex items-center justify-between gap-3 text-start hover:bg-base-content/[0.025] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <IconArrowPath
                    className={`w-4 h-4 text-base-content/80 shrink-0 ${
                      isLoadingIntel ? "animate-spin" : ""
                    }`}
                  />
                  <div>
                    <p className="text-sm font-semibold text-base-content">
                      실시간 관측 피드 강제 동기화
                    </p>
                    <p
                      className="text-xs"
                      style={{ color: "var(--label-secondary)" }}
                    >
                      공식 RSS · arXiv · OpenRouter · Polymarket 캐시 즉시 갱신
                    </p>
                  </div>
                </div>
              </button>

              {!isStandalonePwa && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("selection");
                    onInstallPwa();
                  }}
                  className="w-full min-h-14 py-3 flex items-center justify-between gap-3 text-start hover:bg-base-content/[0.025] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <IconDownload className="w-4 h-4 text-base-content/80 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-base-content">
                        ATRC 앱 설치 (PWA)…
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--label-secondary)" }}
                      >
                        iPhone 홈 화면 또는 데스크톱 독립 앱으로 바로 실행
                      </p>
                    </div>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onNavigateSection("x-feed");
                }}
                className="w-full min-h-14 py-3 flex items-center justify-between gap-3 text-start hover:bg-base-content/[0.025] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <IconDocument className="w-4 h-4 text-base-content/80 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-base-content">
                      내 커스텀 피드 관리 ({customFeeds.length}/10)
                    </p>
                    <p
                      className="text-xs"
                      style={{ color: "var(--label-secondary)" }}
                    >
                      인물 X 피드에서 Bluesky · RSS · X 계정을 직접 추가·관리합니다.
                    </p>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onTabChange("saved");
                }}
                className="w-full min-h-14 py-3 flex items-center justify-between gap-3 text-start hover:bg-base-content/[0.025] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <IconBookmark className="w-4 h-4 text-base-content/80 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-base-content">
                      통합 저장함 바로가기 ({totalSavedCount}건)
                    </p>
                    <p
                      className="text-xs"
                      style={{ color: "var(--label-secondary)" }}
                    >
                      저장한 시그널 · 소셜 포스트 · 관심 모델 일괄 관리
                    </p>
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

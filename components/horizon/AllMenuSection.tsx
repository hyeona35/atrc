"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { LiveSignalItem, PredictionMarketItem } from "@/lib/server/liveIntel";
import {
  ATRC_STORE_EVENT,
  buildAtrcBackupPayload,
  generateAtrcOpmlXml,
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
  updateSavedItemMeta,
  writeWatchlistKeywords,
  type CustomFeedSource,
  type MyForecastState,
  type SavedItemKind,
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
  IconSearch,
  IconSliders,
  IconSparkles,
  IconTrash,
  IconUploadCloud,
  IconXMark,
} from "@/components/ui/icons";
import { useModal, useToast } from "@/context/OverlayContext";
import { triggerHaptic } from "@/lib/haptics";
import { TelemetryHistorySection } from "./MilestoneReadinessSection";
import { SavedItemAnnotationEditor } from "./SavedItemAnnotationEditor";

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
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [onlyWithNote, setOnlyWithNote] = useState<boolean>(false);
  const [editingTarget, setEditingTarget] = useState<{
    kind: SavedItemKind;
    id: string;
  } | null>(null);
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

  const { allTagCounts, annotatedCount } = useMemo(() => {
    const counts = new Map<string, number>();
    let withNote = 0;
    const collect = (item: { note?: string; tags?: string[] }) => {
      if (item.note && item.note.trim().length > 0) withNote += 1;
      for (const t of item.tags ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    };
    savedSignals.forEach(collect);
    savedSocial.forEach(collect);
    savedModels.forEach(collect);
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    return { allTagCounts: sorted, annotatedCount: withNote };
  }, [savedSignals, savedSocial, savedModels]);

  const normalizedQuery = savedSearch.trim().toLowerCase();

  const filteredSignals = useMemo(() => {
    return savedSignals.filter((item) => {
      if (onlyWithNote && !item.note) return false;
      if (
        selectedTag &&
        !(item.tags ?? []).some((t) => t.toLowerCase() === selectedTag.toLowerCase())
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      const hay = `${item.titleKo} ${item.sourceName} ${item.summaryKo} ${item.note ?? ""} ${(item.tags ?? []).join(" ")}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [savedSignals, onlyWithNote, selectedTag, normalizedQuery]);

  const filteredSocial = useMemo(() => {
    return savedSocial.filter((post) => {
      if (onlyWithNote && !post.note) return false;
      if (
        selectedTag &&
        !(post.tags ?? []).some((t) => t.toLowerCase() === selectedTag.toLowerCase())
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      const hay = `${post.authorName} ${post.handle} ${post.sourceLabel} ${post.summaryKo} ${post.note ?? ""} ${(post.tags ?? []).join(" ")}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [savedSocial, onlyWithNote, selectedTag, normalizedQuery]);

  const filteredModels = useMemo(() => {
    return savedModels.filter((model) => {
      if (onlyWithNote && !model.note) return false;
      if (
        selectedTag &&
        !(model.tags ?? []).some((t) => t.toLowerCase() === selectedTag.toLowerCase())
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      const hay = `${model.name} ${model.provider} ${model.note ?? ""} ${(model.tags ?? []).join(" ")}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [savedModels, onlyWithNote, selectedTag, normalizedQuery]);

  const filteredSavedTotal =
    (savedFilter === "all" || savedFilter === "signals" ? filteredSignals.length : 0) +
    (savedFilter === "all" || savedFilter === "social" ? filteredSocial.length : 0) +
    (savedFilter === "all" || savedFilter === "models" ? filteredModels.length : 0);

  const hasActiveSavedSubfilter =
    normalizedQuery.length > 0 || selectedTag !== null || onlyWithNote;

  const handleSaveAnnotation = (
    kind: SavedItemKind,
    id: string,
    label: string,
    next: { note: string; tags: string[] }
  ) => {
    const prev = updateSavedItemMeta(kind, id, next);
    setEditingTarget(null);
    if (!prev) return;
    showToast({
      title: "연구 메모 · 태그 저장됨",
      description: label,
      variant: "success",
      undoLabel: "실행 취소",
      onUndo: () => {
        updateSavedItemMeta(kind, id, {
          note: prev.prevNote,
          tags: prev.prevTags,
        });
      },
    });
  };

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
    const fmtTags = (tags?: string[]) =>
      tags && tags.length > 0 ? ` [${tags.map((t) => `#${t}`).join(" ")}]` : "";
    const fmtNote = (note?: string) => (note ? `\n  - 메모: ${note}` : "");
    const lines = [
      `# ATRC 통합 저장함 (${today})`,
      "",
      `## 저장된 시그널 (${savedSignals.length}건)`,
      ...savedSignals.map(
        (s) =>
          `- **[${s.sourceName}]** ${s.titleKo}${fmtTags(s.tags)}\n  - ${s.summaryKo}${fmtNote(s.note)}\n  - ${s.url}`
      ),
      "",
      `## 저장된 X · 소셜 포스트 (${savedSocial.length}건)`,
      ...savedSocial.map(
        (p) =>
          `- **[${p.tier}] ${p.authorName} (${p.handle} · ${p.sourceLabel})**${fmtTags(p.tags)}: ${p.summaryKo}${fmtNote(p.note)}\n  - ${p.url}`
      ),
      "",
      `## 관심 프론티어 모델 (${savedModels.length}개)`,
      ...savedModels.map(
        (m) =>
          `- **${m.name}** (${m.provider})${fmtTags(m.tags)} · 컨텍스트 ${formatContextShort(
            m.contextLength
          )} · 입력 ${m.promptPricePerMillion} / 출력 ${m.completionPricePerMillion}${fmtNote(m.note)}`
      ),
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
      description: `${totalSavedCount}건의 저장 항목(메모·태그 포함)을 Markdown으로 내려받았습니다.`,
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

  const handleExportOpml = () => {
    triggerHaptic("light");
    const today = new Date().toISOString().slice(0, 10);
    const { xml, totalFeeds } = generateAtrcOpmlXml(customFeeds);
    const blob = new Blob([xml], {
      type: "text/x-opml+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `atrc-rss-subscriptions-${today}.opml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast({
      title: "OPML 2.0 구독 목록 내보내기 완료",
      description: `공식 랩·연구자·커스텀 피드 총 ${totalFeeds}종을 OPML 파일로 저장했습니다.`,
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

          {totalSavedCount > 0 && (
            <search
              aria-label="통합 저장함 검색 및 태그 필터"
              className="p-4 rounded-3xl material-regular space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="saved-hub-search"
                    className="text-xs font-bold text-base-content inline-flex items-center gap-1.5"
                  >
                    <IconSearch className="w-3.5 h-3.5 text-base-content/60" />
                    <span>저장함 검색 (제목 · 메모 · 태그)</span>
                  </label>
                  <div className="relative">
                    <input
                      id="saved-hub-search"
                      name="saved_search"
                      type="search"
                      value={savedSearch}
                      onChange={(e) => setSavedSearch(e.target.value)}
                      placeholder="키워드, #태그 또는 메모 내용 입력…"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full min-h-11 rounded-2xl border border-base-content/15 bg-base-100/80 ps-3.5 pe-11 text-base sm:text-sm text-base-content placeholder:text-base-content/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    />
                    {savedSearch.length > 0 && (
                      <button
                        type="button"
                        aria-label="저장함 검색어 지우기"
                        onClick={() => setSavedSearch("")}
                        className="absolute end-0 top-1/2 -translate-y-1/2 min-w-11 min-h-11 inline-flex items-center justify-center text-base-content/55 hover:text-base-content pst-press"
                      >
                        <IconXMark className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-pressed={onlyWithNote}
                    onClick={() => {
                      triggerHaptic("selection");
                      setOnlyWithNote((prev) => !prev);
                    }}
                    className={`min-h-11 px-3.5 rounded-2xl text-xs font-semibold border transition-colors pst-press ${
                      onlyWithNote
                        ? "bg-primary text-primary-content border-primary"
                        : "border-base-content/15 text-base-content/75 hover:text-base-content hover:bg-base-content/5"
                    }`}
                  >
                    메모 있음 ({annotatedCount})
                  </button>

                  {hasActiveSavedSubfilter && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        setSavedSearch("");
                        setSelectedTag(null);
                        setOnlyWithNote(false);
                      }}
                      className="min-h-11 px-3 rounded-2xl text-xs font-semibold text-base-content/70 hover:text-base-content hover:bg-base-content/5 pst-press"
                    >
                      필터 초기화
                    </button>
                  )}
                </div>
              </div>

              {allTagCounts.length > 0 && (
                <div
                  role="group"
                  aria-label="사용 중인 연구 태그 필터"
                  className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-base-content/8"
                >
                  <button
                    type="button"
                    aria-pressed={selectedTag === null}
                    onClick={() => {
                      triggerHaptic("selection");
                      setSelectedTag(null);
                    }}
                    className={`min-h-11 px-3 rounded-2xl text-xs font-semibold border transition-colors pst-press ${
                      selectedTag === null
                        ? "bg-base-content/10 text-base-content border-base-content/20"
                        : "border-transparent text-base-content/65 hover:text-base-content"
                    }`}
                  >
                    모든 태그
                  </button>
                  {allTagCounts.map(([tag, count]) => {
                    const active =
                      selectedTag?.toLowerCase() === tag.toLowerCase();
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          triggerHaptic("selection");
                          setSelectedTag((prev) =>
                            prev?.toLowerCase() === tag.toLowerCase()
                              ? null
                              : tag
                          );
                        }}
                        className={`min-h-11 px-3 rounded-2xl text-xs font-mono font-semibold border transition-colors pst-press ${
                          active
                            ? "bg-primary text-primary-content border-primary"
                            : "border-base-content/12 text-base-content/80 hover:border-primary/40 hover:text-base-content"
                        }`}
                      >
                        #{tag}{" "}
                        <span className="opacity-70 tabular-nums">{count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </search>
          )}

          {totalSavedCount === 0 ? (
            <EmptyState
              title="저장된 항목이 없습니다"
              description="실시간 시그널, 인물 X 피드 또는 프론티어 모델 목록에서 북마크 아이콘을 눌러 보관해 보세요."
            />
          ) : filteredSavedTotal === 0 ? (
            <EmptyState
              title="일치하는 저장 항목이 없습니다"
              description="검색어, 태그 또는 메모 필터 조건을 완화해 보세요."
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSavedSearch("");
                    setSelectedTag(null);
                    setOnlyWithNote(false);
                    setSavedFilter("all");
                  }}
                >
                  저장함 필터 초기화
                </Button>
              }
            />
          ) : (
            <div className="space-y-6">
              {(savedFilter === "all" || savedFilter === "signals") &&
                filteredSignals.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60 px-1">
                      저장된 시그널 ({filteredSignals.length})
                    </h3>
                    <div className="divide-y divide-base-content/10 border-y border-base-content/10">
                      {filteredSignals.map((item) => {
                        const isEditing =
                          editingTarget?.kind === "signal" &&
                          editingTarget.id === item.id;
                        const hasMeta =
                          Boolean(item.note) ||
                          Boolean(item.tags && item.tags.length > 0);
                        return (
                          <div key={item.id} className="py-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1.5 min-w-0 flex-1">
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
                                {item.tags && item.tags.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    {item.tags.map((tag) => (
                                      <button
                                        key={tag}
                                        type="button"
                                        onClick={() => {
                                          triggerHaptic("selection");
                                          setSelectedTag((prev) =>
                                            prev?.toLowerCase() ===
                                            tag.toLowerCase()
                                              ? null
                                              : tag
                                          );
                                        }}
                                        className="min-h-8 px-2.5 rounded-xl bg-primary/10 text-[11px] font-mono font-semibold text-primary hover:bg-primary/20 transition-colors pst-press"
                                      >
                                        #{tag}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {item.note && (
                                  <p className="text-xs leading-relaxed text-base-content/90 border-s-2 border-primary/45 ps-3 py-0.5 break-keep">
                                    {item.note}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  aria-expanded={isEditing}
                                  aria-label={
                                    hasMeta ? "연구 메모 · 태그 편집" : "연구 메모 · 태그 추가"
                                  }
                                  title={hasMeta ? "메모 · 태그 편집" : "메모 · 태그 추가"}
                                  onClick={() => {
                                    triggerHaptic("light");
                                    setEditingTarget((prev) =>
                                      prev?.kind === "signal" &&
                                      prev.id === item.id
                                        ? null
                                        : { kind: "signal", id: item.id }
                                    );
                                  }}
                                  className={`min-h-11 px-2.5 inline-flex items-center justify-center rounded-2xl text-xs font-semibold transition-colors pst-press ${
                                    isEditing || hasMeta
                                      ? "text-primary bg-primary/10"
                                      : "text-base-content/70 hover:text-base-content hover:bg-base-content/5"
                                  }`}
                                >
                                  {hasMeta ? "메모 편집" : "+ 메모"}
                                </button>
                                <button
                                  type="button"
                                  aria-label="요약 복사"
                                  title="요약 복사"
                                  onClick={() =>
                                    void handleCopyCitation(
                                      `**[${item.sourceName}] ${item.titleKo}**\n> ${item.summaryKo}${
                                        item.note ? `\n- 메모: ${item.note}` : ""
                                      }\n- 원문: ${item.url}`,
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
                              <SavedItemAnnotationEditor
                                itemTitle={item.titleKo}
                                initialNote={item.note}
                                initialTags={item.tags}
                                onSave={(next) =>
                                  handleSaveAnnotation(
                                    "signal",
                                    item.id,
                                    item.titleKo,
                                    next
                                  )
                                }
                                onCancel={() => setEditingTarget(null)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {(savedFilter === "all" || savedFilter === "social") &&
                filteredSocial.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60 px-1">
                      저장된 X · 소셜 포스트 ({filteredSocial.length})
                    </h3>
                    <div className="divide-y divide-base-content/10 border-y border-base-content/10">
                      {filteredSocial.map((post) => {
                        const isEditing =
                          editingTarget?.kind === "social" &&
                          editingTarget.id === post.id;
                        const hasMeta =
                          Boolean(post.note) ||
                          Boolean(post.tags && post.tags.length > 0);
                        return (
                          <div key={post.id} className="py-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1.5 min-w-0 flex-1">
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
                                {post.tags && post.tags.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    {post.tags.map((tag) => (
                                      <button
                                        key={tag}
                                        type="button"
                                        onClick={() => {
                                          triggerHaptic("selection");
                                          setSelectedTag((prev) =>
                                            prev?.toLowerCase() ===
                                            tag.toLowerCase()
                                              ? null
                                              : tag
                                          );
                                        }}
                                        className="min-h-8 px-2.5 rounded-xl bg-primary/10 text-[11px] font-mono font-semibold text-primary hover:bg-primary/20 transition-colors pst-press"
                                      >
                                        #{tag}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {post.note && (
                                  <p className="text-xs leading-relaxed text-base-content/90 border-s-2 border-primary/45 ps-3 py-0.5 break-keep">
                                    {post.note}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  aria-expanded={isEditing}
                                  aria-label={
                                    hasMeta ? "연구 메모 · 태그 편집" : "연구 메모 · 태그 추가"
                                  }
                                  title={hasMeta ? "메모 · 태그 편집" : "메모 · 태그 추가"}
                                  onClick={() => {
                                    triggerHaptic("light");
                                    setEditingTarget((prev) =>
                                      prev?.kind === "social" &&
                                      prev.id === post.id
                                        ? null
                                        : { kind: "social", id: post.id }
                                    );
                                  }}
                                  className={`min-h-11 px-2.5 inline-flex items-center justify-center rounded-2xl text-xs font-semibold transition-colors pst-press ${
                                    isEditing || hasMeta
                                      ? "text-primary bg-primary/10"
                                      : "text-base-content/70 hover:text-base-content hover:bg-base-content/5"
                                  }`}
                                >
                                  {hasMeta ? "메모 편집" : "+ 메모"}
                                </button>
                                <button
                                  type="button"
                                  aria-label="요약 복사"
                                  title="요약 복사"
                                  onClick={() =>
                                    void handleCopyCitation(
                                      `[${post.tier}] ${post.authorName} (${post.handle}) · ${post.sourceLabel}\n${post.summaryKo}${
                                        post.note ? `\n메모: ${post.note}` : ""
                                      }\n${post.url}`,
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
                              <SavedItemAnnotationEditor
                                itemTitle={`${post.authorName} (${post.handle})`}
                                initialNote={post.note}
                                initialTags={post.tags}
                                onSave={(next) =>
                                  handleSaveAnnotation(
                                    "social",
                                    post.id,
                                    `${post.authorName} (${post.handle})`,
                                    next
                                  )
                                }
                                onCancel={() => setEditingTarget(null)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {(savedFilter === "all" || savedFilter === "models") &&
                filteredModels.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60 px-1">
                      관심 프론티어 모델 ({filteredModels.length})
                    </h3>
                    <div className="divide-y divide-base-content/10 border-y border-base-content/10">
                      {filteredModels.map((model) => {
                        const isEditing =
                          editingTarget?.kind === "model" &&
                          editingTarget.id === model.id;
                        const hasMeta =
                          Boolean(model.note) ||
                          Boolean(model.tags && model.tags.length > 0);
                        return (
                          <div key={model.id} className="py-3.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-1 flex-1">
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
                                {model.tags && model.tags.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    {model.tags.map((tag) => (
                                      <button
                                        key={tag}
                                        type="button"
                                        onClick={() => {
                                          triggerHaptic("selection");
                                          setSelectedTag((prev) =>
                                            prev?.toLowerCase() ===
                                            tag.toLowerCase()
                                              ? null
                                              : tag
                                          );
                                        }}
                                        className="min-h-8 px-2.5 rounded-xl bg-primary/10 text-[11px] font-mono font-semibold text-primary hover:bg-primary/20 transition-colors pst-press"
                                      >
                                        #{tag}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {model.note && (
                                  <p className="text-xs leading-relaxed text-base-content/90 border-s-2 border-primary/45 ps-3 py-0.5 break-keep">
                                    {model.note}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  aria-expanded={isEditing}
                                  aria-label={
                                    hasMeta ? "연구 메모 · 태그 편집" : "연구 메모 · 태그 추가"
                                  }
                                  title={hasMeta ? "메모 · 태그 편집" : "메모 · 태그 추가"}
                                  onClick={() => {
                                    triggerHaptic("light");
                                    setEditingTarget((prev) =>
                                      prev?.kind === "model" &&
                                      prev.id === model.id
                                        ? null
                                        : { kind: "model", id: model.id }
                                    );
                                  }}
                                  className={`min-h-11 px-2.5 inline-flex items-center justify-center rounded-2xl text-xs font-semibold transition-colors pst-press ${
                                    isEditing || hasMeta
                                      ? "text-primary bg-primary/10"
                                      : "text-base-content/70 hover:text-base-content hover:bg-base-content/5"
                                  }`}
                                >
                                  {hasMeta ? "메모 편집" : "+ 메모"}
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
                              <SavedItemAnnotationEditor
                                itemTitle={model.name}
                                initialNote={model.note}
                                initialTags={model.tags}
                                onSave={(next) =>
                                  handleSaveAnnotation(
                                    "model",
                                    model.id,
                                    model.name,
                                    next
                                  )
                                }
                                onCancel={() => setEditingTarget(null)}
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

          {/* OPML 2.0 RSS Subscription Export */}
          <div className="space-y-3 pt-4 border-t border-base-content/10">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-base-content">
                RSS 리더용 구독 목록 내보내기 (OPML 2.0)
              </h3>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--label-secondary)" }}
              >
                ATRC 공식 AI 연구소·평가기관 피드, 검증된 S~D 등급 연구자 블로그 RSS 및 내가 추가한 커스텀 RSS 피드를 표준 OPML 2.0 파일로 묶어 Feedly·Inoreader·NetNewsWire 등에 한 번에 등록할 수 있습니다.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportOpml}
                className="min-h-11 px-4 rounded-2xl text-xs font-semibold inline-flex items-center gap-2 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
              >
                <IconDownload className="w-4 h-4" />
                <span>OPML 2.0 파일 다운로드 (.opml)</span>
              </button>
              <a
                href="/feed.xml"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
              >
                <IconExternalLink className="w-3.5 h-3.5" />
                <span>ATRC 자체 RSS 피드 열기</span>
              </a>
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

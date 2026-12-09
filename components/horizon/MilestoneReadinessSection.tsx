"use client";

import React, { useMemo, useState } from "react";
import { ENSEMBLE_CLOCKS } from "@/lib/data/eventHorizonData";
import { IconChevronDown, IconTrash } from "@/components/ui/icons";
import { useToast } from "@/context/OverlayContext";
import { triggerHaptic } from "@/lib/haptics";
import {
  clearHistoryLedger,
  restoreHistoryLedger,
  type TelemetryHistoryEntry,
} from "@/lib/storage/atrcStore";

interface ReadinessMilestoneSpec {
  clockId: "seed-rsi" | "agi" | "rsi" | "asi";
  readinessPercent: number;
  statusLabel: "점화 근접" | "임계 접근" | "중기 진전" | "초기 탐색";
  proxyProgress: number[];
}

const READINESS_SPECS: ReadinessMilestoneSpec[] = [
  {
    clockId: "seed-rsi",
    readinessPercent: 87,
    statusLabel: "점화 근접",
    proxyProgress: [91, 100, 80],
  },
  {
    clockId: "agi",
    readinessPercent: 78,
    statusLabel: "임계 접근",
    proxyProgress: [68, 95, 91],
  },
  {
    clockId: "rsi",
    readinessPercent: 31,
    statusLabel: "중기 진전",
    proxyProgress: [32, 27, 32],
  },
  {
    clockId: "asi",
    readinessPercent: 24,
    statusLabel: "초기 탐색",
    proxyProgress: [77, 6, 20],
  },
];

export interface MilestoneReadinessSectionProps {
  onNavigateModels?: () => void;
  onNavigateMacro?: () => void;
}

export function MilestoneReadinessSection({
  onNavigateModels,
  onNavigateMacro,
}: MilestoneReadinessSectionProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const items = useMemo(() => {
    return READINESS_SPECS.map((spec) => {
      const clock = ENSEMBLE_CLOCKS.find((c) => c.id === spec.clockId)!;
      return {
        ...spec,
        clock,
      };
    });
  }, []);

  const overallPercent = useMemo(() => {
    const weighted =
      items[0]!.readinessPercent * 0.35 +
      items[1]!.readinessPercent * 0.35 +
      items[2]!.readinessPercent * 0.2 +
      items[3]!.readinessPercent * 0.1;
    return Math.round(weighted);
  }, [items]);

  return (
    <section
      aria-labelledby="milestone-readiness-heading"
      className="space-y-4 pt-2"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div className="space-y-1">
          <h2
            id="milestone-readiness-heading"
            className="text-lg sm:text-xl font-extrabold tracking-tight text-base-content"
          >
            4단계 임계 달성도 체크리스트
          </h2>
          <p
            className="text-xs sm:text-sm leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            각 특이점 단계의 검증 가능한 대리 지표(METR · ARC-AGI-3 · SWE-Bench · 인프라) 현재 충족률을 집계합니다.
          </p>
        </div>
        <p className="text-xs font-mono tabular-nums text-base-content/75 shrink-0">
          가중 종합 진척도{" "}
          <strong className="text-sm font-extrabold text-primary">
            {overallPercent}%
          </strong>
        </p>
      </div>

      {/* Hairline 4-Stage Readiness Matrix */}
      <div className="divide-y divide-base-content/10 border-y border-base-content/10">
        {items.map((item) => {
          const isOpen = expandedId === item.clockId;
          return (
            <div key={item.clockId}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => {
                  triggerHaptic("light");
                  setExpandedId((prev) =>
                    prev === item.clockId ? null : item.clockId
                  );
                }}
                className="w-full min-h-14 py-3.5 px-1 sm:px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-start hover:bg-base-content/[0.02] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-xs font-bold text-primary w-16 shrink-0">
                    {item.clock.shortCode}
                  </span>
                  <span className="text-sm font-semibold text-base-content truncate">
                    {item.clock.koreanTitle}
                  </span>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3.5 shrink-0">
                  <div
                    className="w-28 sm:w-32 h-1.5 rounded-full bg-base-content/10 overflow-hidden"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${item.readinessPercent}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-base-content w-9 text-end">
                    {item.readinessPercent}%
                  </span>
                  <span
                    className="text-xs whitespace-nowrap w-14 text-end"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {item.statusLabel}
                  </span>
                  <IconChevronDown
                    className={`w-4 h-4 text-base-content/50 transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </div>
              </button>

              {isOpen && (
                <div className="pb-4 pt-1 ps-2 sm:ps-19 pe-2 space-y-3 text-xs">
                  <p
                    className="leading-relaxed"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {item.clock.definition}
                  </p>

                  <div className="space-y-2 border-t border-base-content/8 pt-2.5">
                    {item.clock.keyProxies.map((proxy, idx) => {
                      const pct = item.proxyProgress[idx] ?? item.readinessPercent;
                      return (
                        <div key={proxy.label} className="space-y-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-medium text-base-content/85">
                              {proxy.label}
                            </span>
                            <span className="font-mono tabular-nums text-[11px]">
                              <strong className="text-base-content">
                                {proxy.current}
                              </strong>{" "}
                              <span style={{ color: "var(--label-secondary)" }}>
                                / 목표 {proxy.target}
                              </span>
                            </span>
                          </div>
                          <div
                            className="h-1 w-full rounded-full bg-base-content/10 overflow-hidden"
                            aria-hidden="true"
                          >
                            <div
                              className={`h-full rounded-full ${
                                pct >= 90 ? "bg-success" : "bg-secondary"
                              }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {(onNavigateModels || onNavigateMacro) && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {onNavigateModels && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            onNavigateModels();
                          }}
                          className="min-h-11 px-1 text-xs font-semibold text-primary hover:underline underline-offset-4 pst-press cursor-pointer"
                        >
                          벤치마크 · 모델 상세 보기 →
                        </button>
                      )}
                      {onNavigateMacro && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            onNavigateMacro();
                          }}
                          className="min-h-11 px-1 text-xs font-semibold text-base-content/75 hover:text-base-content pst-press cursor-pointer"
                        >
                          거시 · 전력 지표 보기 →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Local Privacy-First Telemetry History Ledger Viewer                        */
/* -------------------------------------------------------------------------- */

function formatLedgerTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}.${dd} ${hh}:${mi}`;
}

export interface TelemetryHistorySectionProps {
  historyLedger: TelemetryHistoryEntry[];
}

export function TelemetryHistorySection({
  historyLedger,
}: TelemetryHistorySectionProps) {
  const { showToast } = useToast();

  const priceSeries = useMemo(() => {
    return historyLedger
      .map((e) => e.medianBlendedPrice)
      .filter((v): v is number => v !== null && Number.isFinite(v));
  }, [historyLedger]);

  const ratioSeries = useMemo(() => {
    return historyLedger.map((e) => e.reasoningPaperRatioPercent);
  }, [historyLedger]);

  const buildPolyline = (values: number[]) => {
    if (values.length < 2) return "";
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(0.1, max - min);
    return values
      .map((v, i) => {
        const x = (i / (values.length - 1)) * 120;
        const y = 24 - ((v - min) / span) * 20;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const handleClearLedger = () => {
    if (historyLedger.length === 0) return;
    triggerHaptic("light");
    const backup = clearHistoryLedger();
    showToast({
      title: `관측 이력 ${backup.length}건 초기화됨`,
      description: "실수로 지웠다면 바로 복원할 수 있습니다.",
      variant: "info",
      undoLabel: "실행 취소",
      onUndo: () => restoreHistoryLedger(backup),
    });
  };

  return (
    <div className="space-y-4 pt-6 border-t border-base-content/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-base-content">
            내 브라우저 관측 이력 장부 ({historyLedger.length}/60)
          </h3>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            방문·동기화 시점의 추론 단가 중앙값, 오픈웨이트 비중, arXiv 추론 논문 비율 및 예측 시장 확률을 기기 내부에만 기록합니다.
          </p>
        </div>

        {historyLedger.length > 0 && (
          <button
            type="button"
            onClick={handleClearLedger}
            className="min-h-11 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content/75 hover:text-error hover:border-error/40 pst-press cursor-pointer"
          >
            <IconTrash className="w-3.5 h-3.5" />
            <span>이력 초기화</span>
          </button>
        )}
      </div>

      {historyLedger.length === 0 ? (
        <p
          className="text-xs py-4 border-y border-base-content/10"
          style={{ color: "var(--label-secondary)" }}
        >
          아직 기록된 스냅샷이 없습니다. 실시간 피드가 동기화되면 자동으로 누적됩니다.
        </p>
      ) : (
        <div className="space-y-4">
          {historyLedger.length >= 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-base-content/10 border-y border-base-content/10">
              <div className="py-3.5 sm:pe-5 flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <p style={{ color: "var(--label-secondary)" }}>
                    중앙 추론 단가 추이 ($/1M)
                  </p>
                  <p className="font-mono font-bold tabular-nums text-base-content">
                    {priceSeries.length >= 2
                      ? `$${priceSeries[0]!.toFixed(2)} → $${priceSeries[priceSeries.length - 1]!.toFixed(2)}`
                      : "-"}
                  </p>
                </div>
                {priceSeries.length >= 2 && (
                  <svg
                    width="120"
                    height="28"
                    viewBox="0 0 120 28"
                    aria-hidden="true"
                    className="text-primary shrink-0"
                  >
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={buildPolyline(priceSeries)}
                    />
                  </svg>
                )}
              </div>

              <div className="py-3.5 sm:ps-5 flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <p style={{ color: "var(--label-secondary)" }}>
                    arXiv 에이전트·추론 논문 비중
                  </p>
                  <p className="font-mono font-bold tabular-nums text-base-content">
                    {ratioSeries[0]}% → {ratioSeries[ratioSeries.length - 1]}%
                  </p>
                </div>
                <svg
                  width="120"
                  height="28"
                  viewBox="0 0 120 28"
                  aria-hidden="true"
                  className="text-secondary shrink-0"
                >
                  <polyline
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={buildPolyline(ratioSeries)}
                  />
                </svg>
              </div>
            </div>
          )}

          {/* Recent Snapshots Table (Newest First, top 8) */}
          <div className="overflow-x-auto border-y border-base-content/10">
            <table className="w-full text-xs text-start font-mono tabular-nums">
              <thead>
                <tr className="border-b border-base-content/10 text-[11px] font-sans text-base-content/60">
                  <th className="py-2.5 pe-3 text-start font-semibold">기록 시각</th>
                  <th className="py-2.5 px-3 text-end font-semibold">중앙 단가</th>
                  <th className="py-2.5 px-3 text-end font-semibold">추적 모델 (OSS)</th>
                  <th className="py-2.5 px-3 text-end font-semibold">추론 논문</th>
                  <th className="py-2.5 ps-3 text-end font-semibold">시그널</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-base-content/8">
                {[...historyLedger]
                  .reverse()
                  .slice(0, 8)
                  .map((row) => (
                    <tr key={row.timestampIso}>
                      <td className="py-2.5 pe-3 text-base-content/80 whitespace-nowrap">
                        {formatLedgerTimestamp(row.timestampIso)}
                      </td>
                      <td className="py-2.5 px-3 text-end font-semibold text-base-content whitespace-nowrap">
                        {row.medianBlendedPrice !== null
                          ? `$${row.medianBlendedPrice.toFixed(2)}`
                          : "-"}
                      </td>
                      <td className="py-2.5 px-3 text-end whitespace-nowrap">
                        {row.liveModelsCount} ({row.openWeightCount})
                      </td>
                      <td className="py-2.5 px-3 text-end text-primary whitespace-nowrap">
                        {row.reasoningPaperRatioPercent}%
                      </td>
                      <td className="py-2.5 ps-3 text-end whitespace-nowrap">
                        {row.signalsCount}건
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

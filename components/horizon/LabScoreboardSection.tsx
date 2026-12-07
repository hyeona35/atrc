"use client";

import React, { useMemo } from "react";
import type { LiveFrontierModel } from "@/lib/server/liveIntel";
import { LAB_SCOREBOARD } from "@/lib/data/eventHorizonData";
import { triggerHaptic } from "@/lib/haptics";

function parseUsdPrice(label: string): number | null {
  if (label === "무료") return 0;
  if (!label.startsWith("$")) return null;
  const num = Number.parseFloat(label.slice(1));
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function formatContextShort(tokens: number): string {
  if (!tokens || tokens <= 0) return "-";
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  return `${Math.round(tokens / 1000)}K`;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

export interface LabScoreboardSectionProps {
  liveModels: LiveFrontierModel[];
  activeProvider: string;
  onSelectProvider: (provider: string) => void;
}

export function LabScoreboardSection({
  liveModels,
  activeProvider,
  onSelectProvider,
}: LabScoreboardSectionProps) {
  const openVsClosedStats = useMemo(() => {
    const openModels = liveModels.filter((m) => m.isOpenWeight);
    const closedModels = liveModels.filter((m) => !m.isOpenWeight);

    const calcBlended = (list: LiveFrontierModel[]) =>
      list
        .map((m) => {
          const pIn = parseUsdPrice(m.promptPricePerMillion);
          const pOut = parseUsdPrice(m.completionPricePerMillion);
          if (pIn === null && pOut === null) return null;
          return ((pIn ?? 0) * 3 + (pOut ?? pIn ?? 0)) / 4;
        })
        .filter((v): v is number => v !== null && Number.isFinite(v));

    const openMedian = computeMedian(calcBlended(openModels));
    const closedMedian = computeMedian(calcBlended(closedModels));

    const openMaxCtx = openModels.reduce(
      (acc, m) => Math.max(acc, m.contextLength),
      0
    );
    const closedMaxCtx = closedModels.reduce(
      (acc, m) => Math.max(acc, m.contextLength),
      0
    );

    const ratio =
      openMedian !== null && openMedian > 0 && closedMedian !== null
        ? Math.round((closedMedian / openMedian) * 10) / 10
        : null;

    return {
      openCount: openModels.length,
      closedCount: closedModels.length,
      openMedian,
      closedMedian,
      openMaxCtx,
      closedMaxCtx,
      ratio,
    };
  }, [liveModels]);

  const enrichedLabs = useMemo(() => {
    return LAB_SCOREBOARD.map((lab) => {
      const models = liveModels.filter((m) => m.provider === lab.providerKey);
      const maxCtx = models.reduce(
        (acc, m) => Math.max(acc, m.contextLength),
        0
      );
      const promptPrices = models
        .map((m) => ({
          label: m.promptPricePerMillion,
          num: parseUsdPrice(m.promptPricePerMillion),
        }))
        .filter((x): x is { label: string; num: number } => x.num !== null)
        .sort((a, b) => a.num - b.num);

      return {
        ...lab,
        liveCount: models.length,
        maxCtx,
        lowestPromptLabel: promptPrices[0]?.label ?? "-",
      };
    });
  }, [liveModels]);

  return (
    <div className="space-y-5 pt-6 border-t border-base-content/10">
      <div className="space-y-1">
        <h3 className="text-base sm:text-lg font-bold tracking-tight text-base-content">
          오픈웨이트 격차 및 7대 AI 연구 랩 스코어보드
        </h3>
        <p className="text-xs leading-relaxed" style={{ color: "var(--label-secondary)" }}>
          실시간 수집 모델의 단가·컨텍스트 분포를 오픈웨이트 vs 독점 API로 비교하고, 연구 랩을 클릭해 상단 레지스트리를 즉시 필터링합니다.
        </p>
      </div>

      {/* Editorial Open-Weight vs Closed API Gap Strip */}
      {liveModels.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-base-content/10 border-y border-base-content/10">
          <div className="py-3.5 sm:pe-5 space-y-1">
            <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
              독점 API vs 오픈웨이트 모델 수
            </p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-base-content">
              {openVsClosedStats.closedCount}종{" "}
              <span className="text-xs font-normal opacity-55">vs</span>{" "}
              <span className="text-secondary">{openVsClosedStats.openCount}종</span>
            </p>
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              최대 컨텍스트 {formatContextShort(openVsClosedStats.closedMaxCtx)} vs{" "}
              {formatContextShort(openVsClosedStats.openMaxCtx)}
            </p>
          </div>

          <div className="py-3.5 sm:px-5 space-y-1">
            <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
              혼합 단가 중앙값 (3:1, $/1M)
            </p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-base-content">
              {openVsClosedStats.closedMedian !== null
                ? `$${openVsClosedStats.closedMedian.toFixed(2)}`
                : "-"}{" "}
              <span className="text-xs font-normal opacity-55">vs</span>{" "}
              <span className="text-primary">
                {openVsClosedStats.openMedian !== null
                  ? `$${openVsClosedStats.openMedian.toFixed(2)}`
                  : "-"}
              </span>
            </p>
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              API 레지스트리 등록 모델 실시간 집계
            </p>
          </div>

          <div className="py-3.5 sm:ps-5 space-y-1">
            <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
              오픈웨이트 추론 가성비 배수
            </p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-primary">
              {openVsClosedStats.ratio !== null
                ? `${openVsClosedStats.ratio.toFixed(1)}× 저렴`
                : "계측 중"}
            </p>
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              {openVsClosedStats.ratio !== null && openVsClosedStats.ratio >= 2
                ? "경량·오픈 가중치가 에이전트 호출 단가 하락 견인"
                : "독점 프론티어 대비 유사 비용대 분포"}
            </p>
          </div>
        </div>
      )}

      {/* 7-Lab Interactive Hairline Scoreboard */}
      <div className="divide-y divide-base-content/10 border-y border-base-content/10">
        {enrichedLabs.map((lab) => {
          const isSelected = activeProvider === lab.providerKey;
          return (
            <button
              key={lab.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                triggerHaptic("selection");
                onSelectProvider(lab.providerKey);
              }}
              className={`w-full min-h-14 py-3.5 px-3 sm:px-4 text-start flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors cursor-pointer pst-press ${
                isSelected
                  ? "border-s-2 border-primary bg-primary/[0.04]"
                  : "hover:bg-base-content/[0.025]"
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-2.5 text-xs">
                  <span
                    className={`text-sm font-bold ${
                      isSelected ? "text-primary" : "text-base-content"
                    }`}
                  >
                    {lab.labName}
                  </span>
                  <span
                    className="font-mono"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {lab.openness} · {lab.safetyFramework}
                  </span>
                </div>
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: "var(--label-secondary)" }}
                >
                  <span className="text-base-content/80 font-medium">
                    {lab.flagshipFocus}
                  </span>{" "}
                  — {lab.strengthSummary}
                </p>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 font-mono text-xs tabular-nums">
                <span className="font-bold text-base-content">
                  {lab.liveCount > 0 ? `추적 ${lab.liveCount}종` : "프로파일"}
                </span>
                <span style={{ color: "var(--label-secondary)" }}>
                  최대 {lab.maxCtx > 0 ? formatContextShort(lab.maxCtx) : "-"} · 최저{" "}
                  {lab.lowestPromptLabel}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

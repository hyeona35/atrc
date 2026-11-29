"use client";

import React, { useMemo, useState } from "react";
import type { LiveFrontierModel } from "@/lib/server/liveIntel";
import { triggerHaptic } from "@/lib/haptics";

type YAxisMode = "context" | "efficiency";

interface PlotPoint {
  model: LiveFrontierModel;
  blendedPrice: number; // $/1M blended (3:1 prompt:completion)
  xNorm: number; // log price [0..1]
  yValue: number;
  yNorm: number; // [0..1]
  isPareto: boolean;
  color: string;
}

const PROVIDER_COLORS: Record<string, string> = {
  OpenAI: "#10a37f",
  Anthropic: "#d97757",
  "Google DeepMind": "#4285f4",
  DeepSeek: "#6366f1",
  Qwen: "#a855f7",
  Meta: "#0ea5e9",
  xAI: "#ec4899",
  Mistral: "#f59e0b",
  "Moonshot AI": "#14b8a6",
  "Liquid AI": "#8b5cf6",
};

function parsePrice(label: string): number | null {
  if (label === "무료") return 0;
  if (!label.startsWith("$")) return null;
  const n = Number.parseFloat(label.slice(1));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function formatCtx(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  return `${Math.round(tokens / 1000)}K`;
}

function computeEfficiencyScore(model: LiveFrontierModel, blendedPrice: number): number {
  const ctxScore = Math.log2(Math.max(16_000, model.contextLength) / 16_000) * 14;
  const modalityBonus = /멀티모달|비전|오디오|이미지/i.test(model.modality) ? 12 : 4;
  const openBonus = model.isOpenWeight ? 10 : 0;
  const costPenalty = Math.log10(Math.max(0.05, blendedPrice) / 0.05) * 11;
  return Math.max(10, Math.min(100, Math.round(52 + ctxScore + modalityBonus + openBonus - costPenalty)));
}

export interface ModelParetoChartProps {
  liveModels: LiveFrontierModel[];
  comparedIds: string[];
  onToggleCompare: (id: string) => void;
}

const SVG_W = 680;
const SVG_H = 300;
const PAD_L = 56;
const PAD_R = 24;
const PAD_T = 20;
const PAD_B = 42;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

export function ModelParetoChart({
  liveModels,
  comparedIds,
  onToggleCompare,
}: ModelParetoChartProps) {
  const [yMode, setYMode] = useState<YAxisMode>("context");
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [onlyOpenWeight, setOnlyOpenWeight] = useState<boolean>(false);

  const { points, paretoLine, providersInChart } = useMemo(() => {
    const priced = liveModels
      .filter((m) => (!onlyOpenWeight || m.isOpenWeight))
      .map((m) => {
        const pIn = parsePrice(m.promptPricePerMillion);
        const pOut = parsePrice(m.completionPricePerMillion);
        if (pIn === null && pOut === null) return null;
        const blended = ((pIn ?? 0) * 3 + (pOut ?? pIn ?? 0)) / 4;
        return { model: m, blended };
      })
      .filter((x): x is { model: LiveFrontierModel; blended: number } => x !== null)
      .slice(0, 48);

    if (priced.length === 0) {
      return {
        points: [] as PlotPoint[],
        paretoLine: "",
        providersInChart: [] as string[],
      };
    }

    const logMinPrice = Math.log10(0.04);
    const logMaxPrice = Math.log10(40);
    const logMinCtx = Math.log10(32_000);
    const logMaxCtx = Math.log10(2_500_000);

    const rawPoints: PlotPoint[] = priced.map(({ model, blended }) => {
      const clampedPrice = Math.min(40, Math.max(0.04, blended === 0 ? 0.045 : blended));
      const xNorm =
        (Math.log10(clampedPrice) - logMinPrice) / (logMaxPrice - logMinPrice);

      const yVal =
        yMode === "context"
          ? Math.max(32_000, model.contextLength)
          : computeEfficiencyScore(model, blended);

      const yNorm =
        yMode === "context"
          ? Math.min(
              1,
              Math.max(
                0,
                (Math.log10(Math.min(2_500_000, yVal)) - logMinCtx) /
                  (logMaxCtx - logMinCtx)
              )
            )
          : Math.min(1, Math.max(0, yVal / 100));

      return {
        model,
        blendedPrice: blended,
        xNorm,
        yValue: yVal,
        yNorm,
        isPareto: false,
        color: PROVIDER_COLORS[model.provider] ?? "#db528d",
      };
    });

    // Compute non-dominated Pareto optimal frontier (lower price & higher yValue)
    const sortedByPrice = [...rawPoints].sort(
      (a, b) => a.blendedPrice - b.blendedPrice || b.yValue - a.yValue
    );
    let maxYSoFar = -Infinity;
    const paretoPts: PlotPoint[] = [];
    for (const pt of sortedByPrice) {
      if (pt.yValue > maxYSoFar + 0.001) {
        pt.isPareto = true;
        maxYSoFar = pt.yValue;
        paretoPts.push(pt);
      }
    }

    const pathStr = paretoPts
      .map((pt, idx) => {
        const cx = PAD_L + pt.xNorm * PLOT_W;
        const cy = PAD_T + (1 - pt.yNorm) * PLOT_H;
        return `${idx === 0 ? "M" : "L"} ${cx.toFixed(1)} ${cy.toFixed(1)}`;
      })
      .join(" ");

    const provs = Array.from(new Set(rawPoints.map((p) => p.model.provider)));
    return { points: rawPoints, paretoLine: pathStr, providersInChart: provs };
  }, [liveModels, yMode, onlyOpenWeight]);

  const activePoint = useMemo(() => {
    if (selectedModelId) {
      const hit = points.find((p) => p.model.id === selectedModelId);
      if (hit) return hit;
    }
    return points.find((p) => p.isPareto) ?? points[0] ?? null;
  }, [points, selectedModelId]);

  const xTicks = [
    { price: 0.05, label: "무료~$0.05" },
    { price: 0.25, label: "$0.25" },
    { price: 1, label: "$1" },
    { price: 5, label: "$5" },
    { price: 20, label: "$20+" },
  ];

  const yTicks =
    yMode === "context"
      ? [
          { norm: 0, label: "32K" },
          { norm: 0.34, label: "128K" },
          { norm: 0.67, label: "512K" },
          { norm: 0.94, label: "2M" },
        ]
      : [
          { norm: 0.2, label: "20" },
          { norm: 0.5, label: "50" },
          { norm: 0.8, label: "80" },
          { norm: 1.0, label: "100" },
        ];

  if (points.length === 0) return null;

  const logMinPrice = Math.log10(0.04);
  const logMaxPrice = Math.log10(40);

  return (
    <div className="space-y-4 pt-6 border-t border-base-content/10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-bold tracking-tight text-base-content">
            가격 대비 효율 프론티어 (Pareto Scatter)
          </h3>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            좌상단일수록 저렴하면서 컨텍스트·효율이 높습니다. 점선으로 연결된 모델이 현재 파레토 최적(비지배) 경계입니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div
            role="group"
            aria-label="Y축 지표 전환"
            className="inline-flex items-center gap-3 border-b border-base-content/10"
          >
            {(
              [
                { id: "context" as const, label: "컨텍스트 창" },
                { id: "efficiency" as const, label: "효율 지수" },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={yMode === opt.id}
                onClick={() => {
                  triggerHaptic("selection");
                  setYMode(opt.id);
                }}
                className={`min-h-11 -mb-px pb-1 border-b-2 font-semibold transition-colors pst-press ${
                  yMode === opt.id
                    ? "border-primary text-base-content"
                    : "border-transparent text-base-content/60 hover:text-base-content"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={onlyOpenWeight}
            onClick={() => {
              triggerHaptic("selection");
              setOnlyOpenWeight((prev) => !prev);
            }}
            className={`min-h-11 px-2 text-xs font-semibold transition-colors pst-press ${
              onlyOpenWeight
                ? "text-primary underline underline-offset-4"
                : "text-base-content/65 hover:text-base-content"
            }`}
          >
            오픈웨이트만
          </button>
        </div>
      </div>

      {/* Responsive Pure SVG Scatter */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label="프론티어 모델 가격 대 효율 파레토 산점도"
          className="w-full min-w-[460px] h-auto select-none"
        >
          {/* Horizontal grid hairlines */}
          {yTicks.map((tick) => {
            const y = PAD_T + (1 - tick.norm) * PLOT_H;
            return (
              <g key={tick.label}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={SVG_W - PAD_R}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.09}
                />
                <text
                  x={PAD_L - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-base-content/55 font-mono"
                  fontSize={10}
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {/* Vertical price ticks (log scale) */}
          {xTicks.map((tick) => {
            const norm =
              (Math.log10(tick.price) - logMinPrice) /
              (logMaxPrice - logMinPrice);
            const x = PAD_L + norm * PLOT_W;
            return (
              <g key={tick.label}>
                <line
                  x1={x}
                  y1={PAD_T}
                  x2={x}
                  y2={PAD_T + PLOT_H}
                  stroke="currentColor"
                  strokeOpacity={0.07}
                />
                <text
                  x={x}
                  y={SVG_H - 18}
                  textAnchor="middle"
                  className="fill-base-content/55 font-mono"
                  fontSize={10}
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {/* Axis Labels */}
          <text
            x={PAD_L + PLOT_W / 2}
            y={SVG_H - 3}
            textAnchor="middle"
            className="fill-base-content/50"
            fontSize={10}
          >
            혼합 API 단가 ($/1M tokens · 로그, 좌측일수록 저렴)
          </text>

          {/* Pareto Frontier Dashed Hairline */}
          {paretoLine && (
            <path
              d={paretoLine}
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              strokeOpacity={0.8}
            />
          )}

          {/* Data Points */}
          {points.map((pt) => {
            const cx = PAD_L + pt.xNorm * PLOT_W;
            const cy = PAD_T + (1 - pt.yNorm) * PLOT_H;
            const isSelected = activePoint?.model.id === pt.model.id;
            const isCompared = comparedIds.includes(pt.model.id);

            return (
              <g
                key={pt.model.id}
                className="cursor-pointer"
                onClick={() => {
                  triggerHaptic("light");
                  setSelectedModelId(pt.model.id);
                }}
                onMouseEnter={() => setSelectedModelId(pt.model.id)}
              >
                {/* Invisible generous hit circle for touch */}
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                {isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={10}
                    fill="none"
                    stroke={pt.color}
                    strokeWidth={1.5}
                    strokeOpacity={0.55}
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={pt.isPareto ? 5.5 : 4}
                  fill={pt.color}
                  fillOpacity={isSelected || pt.isPareto ? 0.95 : 0.6}
                  stroke={isCompared ? "currentColor" : "var(--color-base-100)"}
                  strokeWidth={isCompared ? 2 : 1}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Point Inspector + Provider Legend */}
      {activePoint && (
        <div className="pt-3 border-t border-base-content/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activePoint.color }}
                aria-hidden="true"
              />
              <span className="font-bold text-base-content">
                {activePoint.model.name}
              </span>
              <span
                className="font-mono"
                style={{ color: "var(--label-secondary)" }}
              >
                {activePoint.model.provider}
                {activePoint.isPareto ? " · 파레토 최적" : ""}
              </span>
            </div>
            <p
              className="font-mono tabular-nums"
              style={{ color: "var(--label-secondary)" }}
            >
              컨텍스트 {formatCtx(activePoint.model.contextLength)} · 입력{" "}
              {activePoint.model.promptPricePerMillion} / 출력{" "}
              {activePoint.model.completionPricePerMillion} · 효율 지수{" "}
              {computeEfficiencyScore(
                activePoint.model,
                activePoint.blendedPrice
              )}
              /100
            </p>
          </div>

          <button
            type="button"
            onClick={() => onToggleCompare(activePoint.model.id)}
            className={`min-h-11 px-3.5 rounded-2xl text-xs font-semibold border transition-colors shrink-0 self-start sm:self-auto pst-press ${
              comparedIds.includes(activePoint.model.id)
                ? "border-primary text-primary bg-primary/5"
                : "border-base-content/15 text-base-content hover:bg-base-content/5"
            }`}
          >
            {comparedIds.includes(activePoint.model.id)
              ? "비교 목록에서 제거"
              : "모델 비교에 추가"}
          </button>
        </div>
      )}

      {/* Compact Provider Color Key */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-base-content/65">
        {providersInChart.map((prov) => (
          <span key={prov} className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: PROVIDER_COLORS[prov] ?? "#db528d" }}
              aria-hidden="true"
            />
            <span>{prov}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

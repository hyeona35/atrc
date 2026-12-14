"use client";

import React, { useId, useMemo, useState } from "react";
import type { LiveFrontierModel } from "@/lib/server/liveIntel";
import { triggerHaptic } from "@/lib/haptics";

interface HardwareProfile {
  id: string;
  name: string;
  vramLabel: string;
  capexUsd: number;
  avgPowerKw: number;
  sustainedTokPerSec: number;
  targetTier: string;
}

const HARDWARE_PROFILES: HardwareProfile[] = [
  {
    id: "mac-studio-m4",
    name: "Mac Studio M4 Ultra",
    vramLabel: "192GB 통합메모리",
    capexUsd: 5599,
    avgPowerKw: 0.14,
    sustainedTokPerSec: 42,
    targetTier: "70B Q4 · 개인/소팀 상시 추론",
  },
  {
    id: "rtx-5090-dual",
    name: "RTX 5090 × 2 워크스테이션",
    vramLabel: "64GB GDDR7",
    capexUsd: 6200,
    avgPowerKw: 0.95,
    sustainedTokPerSec: 95,
    targetTier: "32B~70B FP8 · 고속 코딩 에이전트",
  },
  {
    id: "h100-dual",
    name: "H100 80GB × 2 서버",
    vramLabel: "160GB HBM3",
    capexUsd: 64000,
    avgPowerKw: 1.6,
    sustainedTokPerSec: 240,
    targetTier: "70B~120B FP8 · 사내 팀 공용 API",
  },
  {
    id: "b200-node",
    name: "Blackwell B200 × 8 노드",
    vramLabel: "1.4TB HBM3e",
    capexUsd: 420000,
    avgPowerKw: 10.5,
    sustainedTokPerSec: 1400,
    targetTier: "프론티어 MoE · 엔터프라이즈 대규모 서빙",
  },
];

const VOLUME_PRESETS = [
  { label: "10M/월", value: 10 },
  { label: "50M/월", value: 50 },
  { label: "200M/월", value: 200 },
  { label: "1,000M/월", value: 1000 },
] as const;

const API_PRICE_PRESETS = [
  { label: "경량 $0.5", value: 0.5 },
  { label: "주력 $3.5", value: 3.5 },
  { label: "추론 $12.0", value: 12.0 },
] as const;

function parseUsdPrice(label: string): number | null {
  if (label === "무료") return 0;
  if (!label.startsWith("$")) return null;
  const num = Number.parseFloat(label.slice(1));
  return Number.isFinite(num) ? num : null;
}

function formatUsd(amount: number): string {
  if (amount >= 10000) return `$${Math.round(amount).toLocaleString("ko-KR")}`;
  if (amount >= 100) return `$${Math.round(amount).toLocaleString("ko-KR")}`;
  return `$${amount.toFixed(2)}`;
}

export interface InferenceRoiCalculatorProps {
  liveModels?: LiveFrontierModel[];
}

export function InferenceRoiCalculator({
  liveModels = [],
}: InferenceRoiCalculatorProps) {
  const volumeSliderId = useId();
  const apiPriceSliderId = useId();
  const kwhSliderId = useId();

  const medianLivePrice = useMemo(() => {
    const prices = liveModels
      .map((m) => {
        const pIn = parseUsdPrice(m.promptPricePerMillion);
        const pOut = parseUsdPrice(m.completionPricePerMillion);
        if (pIn === null && pOut === null) return null;
        return ((pIn ?? 0) * 4 + (pOut ?? pIn ?? 0)) / 5;
      })
      .filter((v): v is number => v !== null && v > 0)
      .sort((a, b) => a - b);
    if (prices.length === 0) return null;
    return Math.round(prices[Math.floor(prices.length / 2)]! * 100) / 100;
  }, [liveModels]);

  const [selectedHardwareId, setSelectedHardwareId] =
    useState<string>("mac-studio-m4");
  const [monthlyMillionTokens, setMonthlyMillionTokens] = useState<number>(120);
  const [apiBlendedPrice, setApiBlendedPrice] = useState<number>(3.5);
  const [electricityRate, setElectricityRate] = useState<number>(0.14);
  const [amortMonths, setAmortMonths] = useState<24 | 36>(24);

  const evaluations = useMemo(() => {
    const monthlyApiCost = monthlyMillionTokens * apiBlendedPrice;
    const activeHoursPerMonth = 240; // ~8h/day sustained active inference duty

    return HARDWARE_PROFILES.map((hw) => {
      const monthlyElectricityUsd =
        hw.avgPowerKw * activeHoursPerMonth * electricityRate;
      const monthlyDeprecUsd = hw.capexUsd / amortMonths;
      const monthlyLocalTotalUsd = monthlyDeprecUsd + monthlyElectricityUsd;
      const netMonthlySavings = monthlyApiCost - monthlyElectricityUsd;
      const breakEvenMonths =
        netMonthlySavings > 0 ? hw.capexUsd / netMonthlySavings : null;
      const totalSavingsOverHorizon =
        (monthlyApiCost - monthlyLocalTotalUsd) * amortMonths;
      const effectiveLocalPerMillion =
        monthlyMillionTokens > 0
          ? monthlyLocalTotalUsd / monthlyMillionTokens
          : 0;
      const maxMonthlyCapacityM =
        (hw.sustainedTokPerSec * activeHoursPerMonth * 3600) / 1_000_000;
      const capacityRatio =
        maxMonthlyCapacityM > 0
          ? (monthlyMillionTokens / maxMonthlyCapacityM) * 100
          : 100;

      return {
        hw,
        monthlyApiCost,
        monthlyElectricityUsd,
        monthlyDeprecUsd,
        monthlyLocalTotalUsd,
        breakEvenMonths,
        totalSavingsOverHorizon,
        effectiveLocalPerMillion,
        maxMonthlyCapacityM,
        capacityRatio,
      };
    });
  }, [monthlyMillionTokens, apiBlendedPrice, electricityRate, amortMonths]);

  const selectedEval =
    evaluations.find((e) => e.hw.id === selectedHardwareId) ?? evaluations[0]!;

  const maxBar = Math.max(
    selectedEval.monthlyApiCost,
    selectedEval.monthlyLocalTotalUsd,
    1
  );

  return (
    <section
      aria-labelledby="inference-roi-heading"
      className="space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div className="space-y-1">
          <h3
            id="inference-roi-heading"
            className="text-lg sm:text-xl font-bold tracking-tight text-base-content"
          >
            로컬 GPU vs 클라우드 API 손익분기 계산기
          </h3>
          <p
            className="text-xs sm:text-sm leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            월간 추론 토큰량과 API 혼합 단가(입력:출력 4:1)를 기준으로 자체 오픈웨이트 추론 장비의 투자 회수 기간과 실질 단가를 시뮬레이션합니다.
          </p>
        </div>
        {medianLivePrice !== null && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic("selection");
              setApiBlendedPrice(Math.min(25, Math.max(0.2, medianLivePrice)));
            }}
            className="min-h-11 px-3 rounded-2xl border border-base-content/15 text-xs font-semibold text-base-content/85 hover:border-primary/40 hover:text-base-content shrink-0 self-start sm:self-auto pst-press"
          >
            실시간 중앙값 적용 (${medianLivePrice.toFixed(2)}/1M)
          </button>
        )}
      </div>

      <div className="p-5 sm:p-6 rounded-3xl material-regular space-y-6">
        {/* Hardware Selector */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-base-content">
            로컬 추론 하드웨어 프로파일
          </p>
          <div
            role="group"
            aria-label="로컬 하드웨어 프로파일 선택"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2"
          >
            {HARDWARE_PROFILES.map((hw) => {
              const active = hw.id === selectedHardwareId;
              return (
                <button
                  key={hw.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    triggerHaptic("selection");
                    setSelectedHardwareId(hw.id);
                  }}
                  className={`min-h-14 p-3 rounded-2xl border text-start transition-colors pst-press ${
                    active
                      ? "bg-primary/12 border-primary text-base-content"
                      : "border-base-content/12 bg-base-100/50 text-base-content/80 hover:border-base-content/25"
                  }`}
                >
                  <p className="text-xs font-bold leading-snug">{hw.name}</p>
                  <p
                    className="text-[11px] font-mono tabular-nums mt-0.5"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {formatUsd(hw.capexUsd)} · {hw.vramLabel}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Monthly Token Volume */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor={volumeSliderId}
                className="text-xs font-bold text-base-content"
              >
                월간 추론 토큰량
              </label>
              <span className="font-mono text-xs font-extrabold tabular-nums text-primary">
                {monthlyMillionTokens.toLocaleString("ko-KR")}M / 월
              </span>
            </div>
            <input
              id={volumeSliderId}
              type="range"
              min={5}
              max={1500}
              step={5}
              value={monthlyMillionTokens}
              onChange={(e) => setMonthlyMillionTokens(Number(e.target.value))}
              className="range range-primary range-sm w-full min-h-11 py-3"
            />
            <div className="flex flex-wrap gap-1.5">
              {VOLUME_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setMonthlyMillionTokens(p.value);
                  }}
                  className={`min-h-11 px-3 rounded-xl text-xs font-mono font-semibold border transition-colors pst-press ${
                    monthlyMillionTokens === p.value
                      ? "bg-primary text-primary-content border-primary"
                      : "border-base-content/12 text-base-content/75 hover:text-base-content"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* API Blended Price */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor={apiPriceSliderId}
                className="text-xs font-bold text-base-content"
              >
                비교 클라우드 API 단가
              </label>
              <span className="font-mono text-xs font-extrabold tabular-nums text-base-content">
                ${apiBlendedPrice.toFixed(2)} / 1M
              </span>
            </div>
            <input
              id={apiPriceSliderId}
              type="range"
              min={0.2}
              max={25}
              step={0.1}
              value={apiBlendedPrice}
              onChange={(e) => setApiBlendedPrice(Number(e.target.value))}
              className="range range-secondary range-sm w-full min-h-11 py-3"
            />
            <div className="flex flex-wrap gap-1.5">
              {API_PRICE_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setApiBlendedPrice(p.value);
                  }}
                  className={`min-h-11 px-3 rounded-xl text-xs font-mono font-semibold border transition-colors pst-press ${
                    Math.abs(apiBlendedPrice - p.value) < 0.05
                      ? "bg-secondary text-secondary-content border-secondary"
                      : "border-base-content/12 text-base-content/75 hover:text-base-content"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Electricity & Amortization */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor={kwhSliderId}
                className="text-xs font-bold text-base-content"
              >
                전력 요금 · 감가 기간
              </label>
              <span className="font-mono text-xs font-bold tabular-nums text-base-content">
                ${electricityRate.toFixed(2)}/kWh · {amortMonths}개월
              </span>
            </div>
            <input
              id={kwhSliderId}
              type="range"
              min={0.06}
              max={0.4}
              step={0.01}
              value={electricityRate}
              onChange={(e) => setElectricityRate(Number(e.target.value))}
              className="range range-sm w-full min-h-11 py-3"
            />
            <div className="flex items-center gap-1.5">
              {([24, 36] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={amortMonths === m}
                  onClick={() => {
                    triggerHaptic("light");
                    setAmortMonths(m);
                  }}
                  className={`min-h-11 px-3.5 rounded-xl text-xs font-semibold border transition-colors pst-press ${
                    amortMonths === m
                      ? "bg-base-content text-base-100 border-base-content"
                      : "border-base-content/12 text-base-content/75 hover:text-base-content"
                  }`}
                >
                  감가 {m}개월
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Selected Hardware KPI Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-base-content/10">
          <div className="p-3.5 rounded-2xl bg-base-200/45 space-y-1">
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              투자 회수 (손익분기)
            </p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-primary">
              {selectedEval.breakEvenMonths !== null &&
              selectedEval.breakEvenMonths <= 120
                ? `${selectedEval.breakEvenMonths.toFixed(1)}개월`
                : "API 유리"}
            </p>
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              {selectedEval.hw.targetTier}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-base-200/45 space-y-1">
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              월간 클라우드 API 비용
            </p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-base-content">
              {formatUsd(selectedEval.monthlyApiCost)}
            </p>
            <p className="text-[11px] font-mono tabular-nums" style={{ color: "var(--label-secondary)" }}>
              ${apiBlendedPrice.toFixed(2)} × {monthlyMillionTokens}M
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-base-200/45 space-y-1">
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              월간 로컬 총비용 (감가+전력)
            </p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-base-content">
              {formatUsd(selectedEval.monthlyLocalTotalUsd)}
            </p>
            <p className="text-[11px] font-mono tabular-nums" style={{ color: "var(--label-secondary)" }}>
              실질 ${selectedEval.effectiveLocalPerMillion.toFixed(2)} / 1M
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-base-200/45 space-y-1">
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              {amortMonths}개월 누적 손익
            </p>
            <p
              className={`text-lg font-extrabold font-mono tabular-nums ${
                selectedEval.totalSavingsOverHorizon >= 0
                  ? "text-success"
                  : "text-warning"
              }`}
            >
              {selectedEval.totalSavingsOverHorizon >= 0 ? "+" : "-"}
              {formatUsd(Math.abs(selectedEval.totalSavingsOverHorizon))}
            </p>
            <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
              {selectedEval.totalSavingsOverHorizon >= 0
                ? "로컬 운영 절감"
                : "API 사용 절감"}
            </p>
          </div>
        </div>

        {/* Visual Monthly Cost Ratio Bar */}
        <div className="space-y-2.5 text-xs">
          <div className="space-y-1">
            <div className="flex justify-between font-mono tabular-nums">
              <span style={{ color: "var(--label-secondary)" }}>
                클라우드 API 월 비용
              </span>
              <span className="font-bold text-base-content">
                {formatUsd(selectedEval.monthlyApiCost)}/월
              </span>
            </div>
            <div className="h-2 rounded-full bg-base-content/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-secondary transition-all duration-300"
                style={{
                  width: `${Math.min(100, (selectedEval.monthlyApiCost / maxBar) * 100)}%`,
                }}
              />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between font-mono tabular-nums">
              <span style={{ color: "var(--label-secondary)" }}>
                {selectedEval.hw.name} 월 환산 비용 (감가 {formatUsd(selectedEval.monthlyDeprecUsd)} + 전력 {formatUsd(selectedEval.monthlyElectricityUsd)})
              </span>
              <span className="font-bold text-primary">
                {formatUsd(selectedEval.monthlyLocalTotalUsd)}/월
              </span>
            </div>
            <div className="h-2 rounded-full bg-base-content/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{
                  width: `${Math.min(100, (selectedEval.monthlyLocalTotalUsd / maxBar) * 100)}%`,
                }}
              />
            </div>
          </div>
          {selectedEval.capacityRatio > 90 && (
            <p className="text-xs text-warning font-medium pt-1">
              참고: 선택한 월간 토큰량({monthlyMillionTokens}M)이 단일 장비의 일 8시간 기준 처리 여력(약 {Math.round(selectedEval.maxMonthlyCapacityM)}M/월)의 {Math.round(selectedEval.capacityRatio)}%에 도달했습니다. 상위 노드를 검토하세요.
            </p>
          )}
        </div>

        {/* All 4 Profiles Comparison Table */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="inference-roi-table-caption"
          className="overflow-x-auto rounded-2xl border border-base-content/10 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <table className="w-full text-xs text-start border-collapse">
            <caption id="inference-roi-table-caption" className="sr-only">
              로컬 GPU 장비별 월간 추론 비용 및 손익분기점 비교표
            </caption>
            <thead>
              <tr className="border-b border-base-content/10 bg-base-200/40 text-base-content/70">
                <th scope="col" className="py-2.5 ps-3.5 pe-2 text-start font-semibold whitespace-nowrap">
                  하드웨어
                </th>
                <th scope="col" className="py-2.5 px-2 text-end font-semibold whitespace-nowrap">
                  초기 도입비
                </th>
                <th scope="col" className="py-2.5 px-2 text-end font-semibold whitespace-nowrap">
                  월 환산 비용
                </th>
                <th scope="col" className="py-2.5 px-2 text-end font-semibold whitespace-nowrap">
                  실질 $/1M
                </th>
                <th scope="col" className="py-2.5 ps-2 pe-3.5 text-end font-semibold whitespace-nowrap">
                  손익분기
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-base-content/8 font-mono tabular-nums">
              {evaluations.map((row) => {
                const isSelected = row.hw.id === selectedHardwareId;
                return (
                  <tr
                    key={row.hw.id}
                    className={
                      isSelected ? "bg-primary/8 font-bold" : "hover:bg-base-content/[0.02]"
                    }
                  >
                    <th
                      scope="row"
                      className="py-2.5 ps-3.5 pe-2 text-start font-sans font-semibold text-base-content whitespace-nowrap"
                    >
                      {row.hw.name}
                    </th>
                    <td className="py-2.5 px-2 text-end text-base-content/80 whitespace-nowrap">
                      {formatUsd(row.hw.capexUsd)}
                    </td>
                    <td className="py-2.5 px-2 text-end text-base-content whitespace-nowrap">
                      {formatUsd(row.monthlyLocalTotalUsd)}
                    </td>
                    <td className="py-2.5 px-2 text-end text-base-content/85 whitespace-nowrap">
                      ${row.effectiveLocalPerMillion.toFixed(2)}
                    </td>
                    <td className="py-2.5 ps-2 pe-3.5 text-end text-primary whitespace-nowrap">
                      {row.breakEvenMonths !== null && row.breakEvenMonths <= 120
                        ? `${row.breakEvenMonths.toFixed(1)}개월`
                        : "API 유리"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

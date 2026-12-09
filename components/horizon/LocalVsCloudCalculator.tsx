"use client";

import React, { useMemo, useState } from "react";
import { triggerHaptic } from "@/lib/haptics";

type HardwareProfileId = "mac-studio" | "workstation" | "h200-node";

interface HardwareProfile {
  id: HardwareProfileId;
  shortLabel: string;
  label: string;
  specSummary: string;
  capexUsd: number;
  powerWatts: number;
  sustainableDailyTokensM: number;
}

const HARDWARE_PROFILES: HardwareProfile[] = [
  {
    id: "mac-studio",
    shortLabel: "Mac Studio",
    label: "Mac Studio Ultra (192GB · $6,500 · 140W)",
    specSummary: "통합 메모리 192GB · Q4 양자화 70B~235B MoE 로컬 상시 추론",
    capexUsd: 6_500,
    powerWatts: 140,
    sustainableDailyTokensM: 35,
  },
  {
    id: "workstation",
    shortLabel: "2×RTX 5090",
    label: "워크스테이션 2×RTX 5090 ($7,800 · 1,100W)",
    specSummary: "VRAM 64GB · 고속 배치 추론 · 소규모 팀 코딩 에이전트 적합",
    capexUsd: 7_800,
    powerWatts: 1_100,
    sustainableDailyTokensM: 120,
  },
  {
    id: "h200-node",
    shortLabel: "8×H200",
    label: "서버 노드 8×H200 ($280,000 · 6,500W)",
    specSummary: "HBM3e 1.1TB · FP8 프론티어 오픈웨이트 전사 서빙 노드",
    capexUsd: 280_000,
    powerWatts: 6_500,
    sustainableDailyTokensM: 2_500,
  },
];

const WORKLOAD_PRESETS = [
  { id: "solo", label: "개인 개발 (5M/일 · $2.0)", dailyM: 5, pricePerM: 2.0 },
  { id: "agent", label: "코딩 에이전트 (15M/일 · $2.5)", dailyM: 15, pricePerM: 2.5 },
  { id: "team", label: "연구팀 (60M/일 · $3.5)", dailyM: 60, pricePerM: 3.5 },
  { id: "org", label: "전사 파이프라인 (180M/일 · $5.0)", dailyM: 180, pricePerM: 5.0 },
] as const;

const ELECTRICITY_USD_PER_KWH = 0.14;
const AMORTIZATION_MONTHS = 24;
const HOURS_PER_MONTH = 730;
const DAYS_PER_MONTH = 30;

function formatUsd(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 10_000) {
    return `${sign}$${Math.round(abs).toLocaleString("ko-KR")}`;
  }
  return `${sign}$${abs.toLocaleString("ko-KR", {
    minimumFractionDigits: abs < 100 ? 2 : 0,
    maximumFractionDigits: abs < 100 ? 2 : 0,
  })}`;
}

export function LocalVsCloudCalculator() {
  const [profileId, setProfileId] = useState<HardwareProfileId>("mac-studio");
  const [dailyTokensM, setDailyTokensM] = useState<number>(15);
  const [blendedApiPriceUsd, setBlendedApiPriceUsd] = useState<number>(2.5);

  const profile =
    HARDWARE_PROFILES.find((item) => item.id === profileId) ??
    HARDWARE_PROFILES[0];

  const metrics = useMemo(() => {
    const monthlyTokensM = dailyTokensM * DAYS_PER_MONTH;
    const monthlyCloudUsd = monthlyTokensM * blendedApiPriceUsd;
    const monthlyPowerUsd =
      (profile.powerWatts / 1000) * HOURS_PER_MONTH * ELECTRICITY_USD_PER_KWH;
    const monthlyAmortizedLocalUsd =
      profile.capexUsd / AMORTIZATION_MONTHS + monthlyPowerUsd;

    const monthlyOperatingSavings = monthlyCloudUsd - monthlyPowerUsd;
    const breakEvenMonths =
      monthlyOperatingSavings > 0
        ? profile.capexUsd / monthlyOperatingSavings
        : Number.POSITIVE_INFINITY;

    const netSavings12mUsd =
      monthlyCloudUsd * 12 - (profile.capexUsd + monthlyPowerUsd * 12);

    const exceedsThroughput = dailyTokensM > profile.sustainableDailyTokensM;

    let verdictTitle = "클라우드 API 유리";
    let verdictDetail =
      "현재 토큰 사용량에서는 초기 장비 투자금(CAPEX) 회수 기간이 24개월을 초과하므로 종량제 클라우드 API가 경제적입니다.";

    if (exceedsThroughput) {
      verdictTitle = "단일 노드 처리량 한계 초과 (상위 장비 권장)";
      verdictDetail = `선택한 장비(${profile.shortLabel})의 권장 상시 처리량(일 ${profile.sustainableDailyTokensM}M 토큰)을 초과합니다. 다중 노드 증설 또는 상위 서버 노드를 비교해 보세요.`;
    } else if (breakEvenMonths <= 12) {
      verdictTitle = "로컬 자가 호스팅 손익분기 돌파 (1년 이내 회수)";
      verdictDetail = `약 ${breakEvenMonths.toFixed(1)}개월 만에 초기 장비 비용을 회수하며, 12개월 순절감액은 ${formatUsd(netSavings12mUsd)}입니다.`;
    } else if (breakEvenMonths <= AMORTIZATION_MONTHS) {
      verdictTitle = "로컬 자가 호스팅 손익분기 돌파 (2년 감가 기준 유리)";
      verdictDetail = `약 ${breakEvenMonths.toFixed(1)}개월 시점에 손익분기에 도달합니다. 24개월 감가 기준 월 ${formatUsd(monthlyCloudUsd - monthlyAmortizedLocalUsd)} 절감이 예상됩니다.`;
    }

    return {
      monthlyTokensM,
      monthlyCloudUsd,
      monthlyPowerUsd,
      monthlyAmortizedLocalUsd,
      breakEvenMonths,
      netSavings12mUsd,
      exceedsThroughput,
      verdictTitle,
      verdictDetail,
    };
  }, [dailyTokensM, blendedApiPriceUsd, profile]);

  return (
    <div
      id="local-vs-cloud-roi"
      className="pt-6 border-t border-base-content/10 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-base-content">
            로컬 GPU vs 클라우드 API 손익분기 (ROI) 계산기
          </h3>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            오픈웨이트 모델 자가 호스팅 장비 구매(24개월 감가 · 전기료 $0.14/kWh)와 클라우드 API 종량제 지출의 손익분기 개월 수를 비교합니다.
          </p>
        </div>
      </div>

      {/* Hardware Profile Selector (Single-Row Underline Tabs) */}
      <div className="space-y-2">
        <div
          role="group"
          aria-label="로컬 하드웨어 프로필 선택"
          className="flex items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar border-b border-base-content/10 text-xs"
        >
          {HARDWARE_PROFILES.map((item) => {
            const active = item.id === profile.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic("selection");
                  setProfileId(item.id);
                }}
                className={`min-h-11 -mb-px pb-1 border-b-2 font-semibold transition-colors pst-press cursor-pointer shrink-0 whitespace-nowrap ${
                  active
                    ? "border-primary text-base-content"
                    : "border-transparent text-base-content/60 hover:text-base-content"
                }`}
              >
                <span className="sm:hidden">{item.shortLabel}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>
        <p
          className="text-[11px]"
          style={{ color: "var(--label-secondary)" }}
        >
          <span className="sm:hidden font-mono font-semibold text-base-content/80 me-1.5">
            {formatUsd(profile.capexUsd)} · {profile.powerWatts}W
          </span>
          {profile.specSummary}
        </p>
      </div>

      {/* Workload Presets (2x2 compact grid on mobile, inline pills on desktop) */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
        {WORKLOAD_PRESETS.map((preset) => {
          const active =
            dailyTokensM === preset.dailyM &&
            Math.abs(blendedApiPriceUsd - preset.pricePerM) < 0.05;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                triggerHaptic("selection");
                setDailyTokensM(preset.dailyM);
                setBlendedApiPriceUsd(preset.pricePerM);
              }}
              className={`min-h-11 px-3 sm:px-3.5 rounded-2xl text-xs font-semibold border transition-colors pst-press cursor-pointer text-center ${
                active
                  ? "border-primary/50 text-primary bg-primary/8"
                  : "border-base-content/12 text-base-content/75 hover:text-base-content"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Sliders (44px touch targets) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="roi-daily-tokens"
              className="font-semibold text-base-content"
            >
              일일 추론 토큰량
            </label>
            <span className="font-mono font-bold tabular-nums text-primary">
              {dailyTokensM}M / 일{" "}
              <span className="text-[11px] font-normal opacity-65">
                (월 {metrics.monthlyTokensM.toLocaleString("ko-KR")}M)
              </span>
            </span>
          </div>
          <input
            id="roi-daily-tokens"
            type="range"
            min={1}
            max={200}
            step={1}
            value={dailyTokensM}
            onChange={(e) =>
              setDailyTokensM(Number.parseInt(e.target.value, 10))
            }
            className="w-full h-11 min-h-11 accent-primary cursor-pointer"
          />
          <div
            className="flex justify-between text-[11px] font-mono -mt-2"
            style={{ color: "var(--label-secondary)" }}
          >
            <span>1M</span>
            <span>50M</span>
            <span>100M</span>
            <span>200M</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="roi-api-price"
              className="font-semibold text-base-content"
            >
              클라우드 API 혼합 단가 (1M 토큰당)
            </label>
            <span className="font-mono font-bold tabular-nums text-base-content">
              ${blendedApiPriceUsd.toFixed(2)} / 1M
            </span>
          </div>
          <input
            id="roi-api-price"
            type="range"
            min={0.2}
            max={15.0}
            step={0.1}
            value={blendedApiPriceUsd}
            onChange={(e) =>
              setBlendedApiPriceUsd(Number.parseFloat(e.target.value))
            }
            className="w-full h-11 min-h-11 accent-secondary cursor-pointer"
          />
          <div
            className="flex justify-between text-[11px] font-mono -mt-2"
            style={{ color: "var(--label-secondary)" }}
          >
            <span>$0.20 (경량)</span>
            <span>$2.50 (표준)</span>
            <span>$8.00</span>
            <span>$15.00 (프론티어)</span>
          </div>
        </div>
      </div>

      {/* Editorial Hairline Result Matrix (Clean 2x2 on mobile, 4-col on lg) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-base-content/10">
        <div className="py-4 pe-4 border-b lg:border-b-0 border-base-content/10 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            월 클라우드 API 비용
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-base-content">
            {formatUsd(metrics.monthlyCloudUsd)}
          </p>
          <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
            종량제 월간 지출 추정
          </p>
        </div>

        <div className="py-4 ps-4 lg:px-4 border-b lg:border-b-0 border-s border-base-content/10 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            월 로컬 환산 비용 (24개월)
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-base-content">
            {formatUsd(metrics.monthlyAmortizedLocalUsd)}
          </p>
          <p
            className="text-[11px] font-mono tabular-nums"
            style={{ color: "var(--label-secondary)" }}
          >
            전력 월 {formatUsd(metrics.monthlyPowerUsd)} 포함
          </p>
        </div>

        <div className="py-4 pe-4 lg:px-4 lg:border-s border-base-content/10 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            장비 CAPEX 손익분기
          </p>
          <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-primary">
            {Number.isFinite(metrics.breakEvenMonths) &&
            metrics.breakEvenMonths <= 120
              ? `${metrics.breakEvenMonths.toFixed(1)}개월`
              : "120개월+"}
          </p>
          <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
            장비 {formatUsd(profile.capexUsd)} 회수 시점
          </p>
        </div>

        <div className="py-4 ps-4 border-s border-base-content/10 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            12개월 누적 순절감액
          </p>
          <p
            className={`text-xl sm:text-2xl font-extrabold font-mono tabular-nums ${
              metrics.netSavings12mUsd >= 0
                ? "text-success"
                : "text-base-content"
            }`}
          >
            {metrics.netSavings12mUsd >= 0
              ? `+${formatUsd(metrics.netSavings12mUsd)}`
              : formatUsd(metrics.netSavings12mUsd)}
          </p>
          <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
            클라우드 대비 로컬 1년 차액
          </p>
        </div>
      </div>

      {/* Verdict Line */}
      <div className="space-y-1 text-xs">
        <p className="font-bold text-base-content">
          경제성 판정:{" "}
          <span
            className={
              metrics.exceedsThroughput
                ? "text-warning"
                : metrics.breakEvenMonths <= AMORTIZATION_MONTHS
                  ? "text-primary"
                  : "text-base-content/80"
            }
          >
            {metrics.verdictTitle}
          </span>
        </p>
        <p
          className="leading-relaxed"
          style={{ color: "var(--label-secondary)" }}
        >
          {metrics.verdictDetail}
        </p>
      </div>
    </div>
  );
}

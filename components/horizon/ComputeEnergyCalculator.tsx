"use client";

import React, { useMemo, useState } from "react";
import { triggerHaptic } from "@/lib/haptics";

interface ComputePreset {
  id: string;
  label: string;
  exp: number; // log10(FLOPs)
  reference: string;
}

const COMPUTE_PRESETS: ComputePreset[] = [
  { id: "gpt4", label: "10²⁵", exp: 25.3, reference: "GPT-4급 (2023)" },
  { id: "frontier", label: "10²⁶", exp: 26.2, reference: "2026 프론티어" },
  { id: "nextgen", label: "10²⁷", exp: 27.0, reference: "차세대 클러스터" },
  { id: "super", label: "10²⁸", exp: 28.0, reference: "초거대 ASI급" },
];

type AcceleratorProfile = "b200" | "rubin";

const ACCEL_SPECS: Record<
  AcceleratorProfile,
  {
    name: string;
    effectiveFp8Pflops: number; // sustained effective PFLOPs (with ~40% MFU)
    systemPowerKw: number; // per GPU including NVLink/cooling/PUE ~1.25
    systemCapexUsd: number; // per GPU full datacenter CAPEX ($/GPU)
  }
> = {
  b200: {
    name: "Blackwell B200 기준",
    effectiveFp8Pflops: 1.8, // ~4.5 peak * 0.40 MFU
    systemPowerKw: 1.5, // ~1.2kW chip + networking + PUE
    systemCapexUsd: 55_000,
  },
  rubin: {
    name: "Rubin / 차세대 가속기",
    effectiveFp8Pflops: 4.5, // ~2.5x generation step
    systemPowerKw: 2.1,
    systemCapexUsd: 72_000,
  },
};

function formatCompactCount(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000).toLocaleString("ko-KR")}K`;
  return Math.round(val).toLocaleString("ko-KR");
}

function formatPower(mw: number): string {
  if (mw >= 1000) return `${(mw / 1000).toFixed(2)} GW`;
  return `${Math.round(mw).toLocaleString("ko-KR")} MW`;
}

function formatCapex(usdBillions: number): string {
  if (usdBillions >= 100) return `$${Math.round(usdBillions).toLocaleString("ko-KR")}B`;
  if (usdBillions >= 10) return `$${usdBillions.toFixed(1)}B`;
  return `$${usdBillions.toFixed(2)}B`;
}

export function ComputeEnergyCalculator() {
  const [logFlops, setLogFlops] = useState<number>(26.5);
  const [trainingDays, setTrainingDays] = useState<number>(90);
  const [accel, setAccel] = useState<AcceleratorProfile>("b200");

  const metrics = useMemo(() => {
    const spec = ACCEL_SPECS[accel];
    const totalFlops = Math.pow(10, logFlops);
    const runSeconds = trainingDays * 86_400;
    const flopsPerGpu = spec.effectiveFp8Pflops * 1e15 * runSeconds;
    const gpuCount = Math.max(64, totalFlops / flopsPerGpu);
    const powerMw = (gpuCount * spec.systemPowerKw) / 1000;
    const nuclearReactors = powerMw / 1000; // 1GW APR1400-class reference
    const capexBillions = (gpuCount * spec.systemCapexUsd) / 1e9;

    let bottleneckStage = "현행 하이퍼스케일 캠퍼스 수용 가능";
    let bottleneckNote =
      "기존 100~300MW급 데이터센터 및 상용 전력망 범위 내에서 학습 클러스터 구성이 가능합니다.";

    if (powerMw >= 5000) {
      bottleneckStage = "국가 단위 전력망 · 다중 원전 직결 임계";
      bottleneckNote =
        "단일 캠퍼스 송전 한계를 초과하며, 분산 다중 리전(Multi-Campus) 동기화 학습과 전용 원자력·SMR 발전이 필수입니다.";
    } else if (powerMw >= 1000) {
      bottleneckStage = "기가와트(GW) 변전·송전망 병목 구간";
      bottleneckNote =
        "대형 변압기 리드타임(2~4년)과 전력망 인허가가 칩 공급보다 더 강한 물리적 제약으로 작용하는 구간입니다.";
    } else if (powerMw >= 300) {
      bottleneckStage = "대형 캠퍼스 전용 변전소 증설 필요";
      bottleneckNote =
        "신규 발전원 PPA 계약 및 액체냉각(DLC) 기반 고밀도 랙 인프라 전환이 요구됩니다.";
    }

    return {
      gpuCount,
      powerMw,
      nuclearReactors,
      capexBillions,
      bottleneckStage,
      bottleneckNote,
    };
  }, [logFlops, trainingDays, accel]);

  return (
    <div className="pt-6 border-t border-base-content/10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-base-content">
            AI 학습 연산 · 전력 스케일링 계산기
          </h3>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            목표 학습 연산량(FLOPs)과 학습 기간에 따라 필요한 가속기 수량, 연속 전력(GW), 설비투자(CAPEX) 및 전력망 병목 단계를 추정합니다.
          </p>
        </div>

        <div
          role="group"
          aria-label="가속기 세대 선택"
          className="flex items-center gap-4 border-b border-base-content/10 text-xs shrink-0 self-start sm:self-auto"
        >
          {(["b200", "rubin"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={accel === id}
              onClick={() => {
                triggerHaptic("selection");
                setAccel(id);
              }}
              className={`min-h-11 -mb-px pb-1 border-b-2 font-semibold transition-colors pst-press cursor-pointer ${
                accel === id
                  ? "border-primary text-base-content"
                  : "border-transparent text-base-content/60 hover:text-base-content"
              }`}
            >
              {ACCEL_SPECS[id].name}
            </button>
          ))}
        </div>
      </div>

      {/* Presets + Sliders */}
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {COMPUTE_PRESETS.map((preset) => {
            const active = Math.abs(logFlops - preset.exp) < 0.08;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic("selection");
                  setLogFlops(preset.exp);
                }}
                className={`min-h-11 px-3.5 rounded-2xl text-xs font-semibold border transition-colors pst-press cursor-pointer ${
                  active
                    ? "border-primary/50 text-primary bg-primary/8"
                    : "border-base-content/12 text-base-content/75 hover:text-base-content"
                }`}
              >
                <span className="font-mono font-bold">{preset.label}</span>{" "}
                <span className="opacity-75 font-normal">{preset.reference}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="compute-log-flops"
                className="font-semibold text-base-content"
              >
                목표 학습 연산량 (Training Compute)
              </label>
              <span className="font-mono font-bold tabular-nums text-primary">
                10^{logFlops.toFixed(1)} FLOPs
              </span>
            </div>
            <input
              id="compute-log-flops"
              type="range"
              min={25.0}
              max={28.5}
              step={0.1}
              value={logFlops}
              onChange={(e) => setLogFlops(Number.parseFloat(e.target.value))}
              className="w-full h-11 min-h-11 accent-primary cursor-pointer"
            />
            <div
              className="flex justify-between text-[11px] font-mono -mt-2"
              style={{ color: "var(--label-secondary)" }}
            >
              <span>10²⁵</span>
              <span>10²⁶</span>
              <span>10²⁷</span>
              <span>10²⁸.⁵</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="compute-training-days"
                className="font-semibold text-base-content"
              >
                연속 학습 기간 (MFU 40% 가정)
              </label>
              <span className="font-mono font-bold tabular-nums text-base-content">
                {trainingDays}일
              </span>
            </div>
            <input
              id="compute-training-days"
              type="range"
              min={30}
              max={180}
              step={15}
              value={trainingDays}
              onChange={(e) =>
                setTrainingDays(Number.parseInt(e.target.value, 10))
              }
              className="w-full h-11 min-h-11 accent-secondary cursor-pointer"
            />
            <div
              className="flex justify-between text-[11px] font-mono -mt-2"
              style={{ color: "var(--label-secondary)" }}
            >
              <span>30일 (단기 집중)</span>
              <span>90일 (표준)</span>
              <span>180일</span>
            </div>
          </div>
        </div>
      </div>

      {/* Editorial Hairline Physical Estimates */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-base-content/10 border-y border-base-content/10">
        <div className="py-4 sm:pe-5 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            필요 가속기 클러스터
          </p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-base-content">
            {formatCompactCount(metrics.gpuCount)}
            <span className="text-xs font-semibold opacity-65 ms-1">GPUs</span>
          </p>
        </div>

        <div className="py-4 sm:px-5 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            연속 소비 전력 (PUE 1.25)
          </p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-primary">
            {formatPower(metrics.powerMw)}
          </p>
          <p
            className="text-[11px] font-mono tabular-nums"
            style={{ color: "var(--label-secondary)" }}
          >
            1GW 원전 약 {metrics.nuclearReactors.toFixed(2)}기 규모
          </p>
        </div>

        <div className="py-4 sm:ps-5 space-y-1">
          <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
            추정 클러스터 CAPEX
          </p>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-base-content">
            {formatCapex(metrics.capexBillions)}
          </p>
          <p className="text-[11px]" style={{ color: "var(--label-secondary)" }}>
            칩·네트워크·냉각·변전 포함
          </p>
        </div>
      </div>

      {/* Physical Bottleneck Diagnostic Line */}
      <div className="space-y-1 text-xs">
        <p className="font-bold text-base-content">
          물리 병목 진단: <span className="text-primary">{metrics.bottleneckStage}</span>
        </p>
        <p
          className="leading-relaxed"
          style={{ color: "var(--label-secondary)" }}
        >
          {metrics.bottleneckNote}
        </p>
      </div>
    </div>
  );
}

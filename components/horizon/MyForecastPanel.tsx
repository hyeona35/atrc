"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ENSEMBLE_CLOCKS } from "@/lib/data/eventHorizonData";
import type { PredictionMarketItem } from "@/lib/server/liveIntel";
import {
  ATRC_STORE_EVENT,
  clearMyForecast,
  isValidYearMonth,
  readMyForecast,
  writeMyForecast,
  type MyForecastState,
} from "@/lib/storage/atrcStore";
import { IconShare, IconTrash } from "@/components/ui/icons";
import { useToast } from "@/context/OverlayContext";
import { triggerHaptic } from "@/lib/haptics";

const TIMELINE_START_MS = Date.parse("2026-06-01T00:00:00Z");
const TIMELINE_END_MS = Date.parse("2034-06-01T00:00:00Z");

type MilestoneKey = "seedRsi" | "agi" | "rsi" | "asi";

const MILESTONE_FIELDS: Array<{
  key: MilestoneKey;
  clockId: "seed-rsi" | "agi" | "rsi" | "asi";
  label: string;
  queryKey: string;
}> = [
  { key: "seedRsi", clockId: "seed-rsi", label: "Seed RSI", queryKey: "mySeed" },
  { key: "agi", clockId: "agi", label: "AGI", queryKey: "myAgi" },
  { key: "rsi", clockId: "rsi", label: "Full RSI", queryKey: "myRsi" },
  { key: "asi", clockId: "asi", label: "ASI", queryKey: "myAsi" },
];

function yearMonthToMs(ym: string): number {
  return Date.parse(`${ym}-15T00:00:00Z`);
}

function monthDiff(userYm: string, ensembleIso: string): number {
  const [uy, um] = userYm.split("-").map((n) => Number.parseInt(n, 10));
  const ed = new Date(Date.parse(ensembleIso));
  const ey = ed.getUTCFullYear();
  const em = ed.getUTCMonth() + 1;
  return (uy! - ey) * 12 + (um! - em);
}

function toTrackPct(ms: number): number {
  const pct = ((ms - TIMELINE_START_MS) / (TIMELINE_END_MS - TIMELINE_START_MS)) * 100;
  return Math.min(96, Math.max(4, pct));
}

function formatDiffText(diffMonths: number): string {
  if (diffMonths === 0) return "기준선과 일치";
  if (diffMonths < 0) return `기준선보다 ${Math.abs(diffMonths)}개월 빠름`;
  return `기준선보다 ${diffMonths}개월 늦음`;
}

export interface MyForecastPanelProps {
  predictionMarkets: PredictionMarketItem[];
  onSharedParamsDetected?: () => void;
}

export function MyForecastPanel({
  predictionMarkets,
  onSharedParamsDetected,
}: MyForecastPanelProps) {
  const [forecast, setForecast] = useState<MyForecastState>({});
  const [sharedForecast, setSharedForecast] = useState<MyForecastState | null>(
    null
  );
  const { showToast } = useToast();

  useEffect(() => {
    const syncLocal = () => setForecast(readMyForecast());
    const t = window.setTimeout(() => {
      syncLocal();

      // Check URL query params for a shared personal forecast comparison link
      const params = new URLSearchParams(window.location.search);
      const fromUrl: MyForecastState = {};
      for (const field of MILESTONE_FIELDS) {
        const val = params.get(field.queryKey);
        if (isValidYearMonth(val)) {
          fromUrl[field.key] = val;
        }
      }
      const noteParam = params.get("myNote");
      if (noteParam && noteParam.trim()) {
        fromUrl.note = noteParam.trim().slice(0, 120);
      }

      if (
        fromUrl.seedRsi ||
        fromUrl.agi ||
        fromUrl.rsi ||
        fromUrl.asi
      ) {
        setSharedForecast(fromUrl);
        onSharedParamsDetected?.();
      }
    }, 0);

    window.addEventListener(ATRC_STORE_EVENT, syncLocal);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(ATRC_STORE_EVENT, syncLocal);
    };
  }, [onSharedParamsDetected]);

  const activeDisplayForecast = sharedForecast ?? forecast;

  const hasAnyEntry = Boolean(
    activeDisplayForecast.seedRsi ||
      activeDisplayForecast.agi ||
      activeDisplayForecast.rsi ||
      activeDisplayForecast.asi
  );

  const handleFieldChange = (key: MilestoneKey, value: string) => {
    const next: MyForecastState = {
      ...forecast,
      [key]: value || undefined,
    };
    setSharedForecast(null);
    setForecast(next);
    writeMyForecast(next);
  };

  const handleNoteChange = (note: string) => {
    const next: MyForecastState = { ...forecast, note };
    setSharedForecast(null);
    setForecast(next);
    writeMyForecast(next);
  };

  const handleAdoptShared = () => {
    if (!sharedForecast) return;
    triggerHaptic("selection");
    writeMyForecast(sharedForecast);
    setForecast(sharedForecast);
    setSharedForecast(null);
    showToast({
      title: "내 예측으로 저장됨",
      description: "공유받은 시나리오를 브라우저에 저장했습니다.",
      variant: "success",
    });
  };

  const handleClear = () => {
    triggerHaptic("light");
    const prevSnapshot: MyForecastState = { ...forecast };
    clearMyForecast();
    setForecast({});
    setSharedForecast(null);
    showToast({
      title: "내 예측 초기화됨",
      description: "실수로 지웠다면 바로 되돌릴 수 있습니다.",
      variant: "info",
      undoLabel: "실행 취소",
      onUndo: () => {
        writeMyForecast(prevSnapshot);
        setForecast(prevSnapshot);
      },
    });
  };

  const handleCopyShareUrl = async () => {
    triggerHaptic("light");
    const target = activeDisplayForecast;
    const url = new URL(window.location.href);
    url.pathname = "/";
    url.search = "";
    for (const field of MILESTONE_FIELDS) {
      const val = target[field.key];
      if (val && isValidYearMonth(val)) {
        url.searchParams.set(field.queryKey, val);
      }
    }
    if (target.note?.trim()) {
      url.searchParams.set("myNote", target.note.trim());
    }

    try {
      await navigator.clipboard.writeText(url.toString());
      showToast({
        title: "내 예측 비교 링크 복사 완료",
        description: "링크를 열면 ATRC 기준선과 내 예측을 나란히 비교할 수 있습니다.",
        variant: "success",
      });
    } catch {
      showToast({
        title: "링크 복사 실패",
        description: "클립보드 접근 권한을 확인해 주세요.",
        variant: "warning",
      });
    }
  };

  const comparisonRows = useMemo(() => {
    return MILESTONE_FIELDS.map((field) => {
      const clk = ENSEMBLE_CLOCKS.find((c) => c.id === field.clockId)!;
      const userYm = activeDisplayForecast[field.key];
      const ensMs = Date.parse(clk.targetDateIso);
      const userMs = userYm && isValidYearMonth(userYm) ? yearMonthToMs(userYm) : null;
      const diff = userYm && isValidYearMonth(userYm) ? monthDiff(userYm, clk.targetDateIso) : null;
      return {
        ...field,
        clock: clk,
        userYm: userYm ?? "",
        ensPct: toTrackPct(ensMs),
        userPct: userMs ? toTrackPct(userMs) : null,
        diff,
      };
    });
  }, [activeDisplayForecast]);

  return (
    <div className="pt-5 border-t border-base-content/10 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm font-bold text-base-content">
            {sharedForecast
              ? "공유된 도달 예측 시나리오 비교 중"
              : "내 도달 시점 예측 등록 · 비교"}
          </p>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            4개 임계점 중 원하는 항목의 예상 연월을 입력하면 ATRC 기준선 및 예측 시장과 즉시 대조하고 링크로 공유할 수 있습니다.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {sharedForecast && (
            <button
              type="button"
              onClick={handleAdoptShared}
              className="min-h-11 px-3 rounded-2xl text-xs font-semibold border border-primary/40 text-primary hover:bg-primary/5 pst-press"
            >
              내 예측으로 저장
            </button>
          )}
          {hasAnyEntry && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyShareUrl()}
                className="min-h-11 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-base-content/15 text-base-content hover:bg-base-content/5 pst-press"
              >
                <IconShare className="w-3.5 h-3.5" />
                <span>비교 링크 복사</span>
              </button>
              <button
                type="button"
                aria-label="내 예측 초기화"
                title="내 예측 초기화"
                onClick={handleClear}
                className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl border border-base-content/12 text-base-content/60 hover:text-error hover:border-error/30 pst-press"
              >
                <IconTrash className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4-Milestone Editorial Input & Hairline Comparison Rows */}
      <div className="divide-y divide-base-content/10 border-y border-base-content/10">
        {comparisonRows.map((row) => (
          <div
            key={row.key}
            className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-3 sm:items-center"
          >
            <div className="sm:col-span-3 space-y-0.5">
              <label
                htmlFor={`my-forecast-${row.key}`}
                className="text-xs font-bold text-base-content block"
              >
                {row.label}
              </label>
              <p
                className="text-[11px] font-mono tabular-nums"
                style={{ color: "var(--label-secondary)" }}
              >
                ATRC 기준 {row.clock.shortDateLabel}
              </p>
            </div>

            <div className="sm:col-span-3">
              <input
                id={`my-forecast-${row.key}`}
                type="month"
                min="2026-06"
                max="2040-12"
                value={row.userYm}
                onChange={(e) => handleFieldChange(row.key, e.target.value)}
                className="w-full min-h-11 px-3 rounded-xl border border-base-content/15 bg-base-100 text-xs font-mono text-base-content focus:outline-2 focus:outline-primary"
              />
            </div>

            <div className="sm:col-span-6 space-y-1.5">
              {/* Hairline Comparison Track */}
              <div className="relative h-5 flex items-center" aria-hidden="true">
                <div className="w-full h-px bg-base-content/20" />
                {row.userPct !== null && (
                  <div
                    className="absolute h-0.5 bg-primary/55"
                    style={{
                      left: `${Math.min(row.ensPct, row.userPct)}%`,
                      width: `${Math.max(1, Math.abs(row.userPct - row.ensPct))}%`,
                    }}
                  />
                )}
                {/* ATRC Ensemble Dot */}
                <span
                  className="absolute w-2.5 h-2.5 rounded-full bg-base-content/75 -translate-x-1/2"
                  style={{ left: `${row.ensPct}%` }}
                  title={`ATRC 기준 ${row.clock.shortDateLabel}`}
                />
                {/* User Forecast Dot */}
                {row.userPct !== null && (
                  <span
                    className="absolute w-3 h-3 rounded-full bg-primary ring-2 ring-base-100 -translate-x-1/2"
                    style={{ left: `${row.userPct}%` }}
                    title={`내 예측 ${row.userYm.replace("-", ".")}`}
                  />
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span style={{ color: "var(--label-secondary)" }}>
                  {row.diff !== null ? formatDiffText(row.diff) : "연월 미입력"}
                </span>
                <span
                  className={
                    row.userYm ? "text-primary font-semibold" : "opacity-50"
                  }
                >
                  {row.userYm ? `내 예측 ${row.userYm.replace("-", ".")}` : "2026 — 2034"}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Optional 1-line rationale memo + Polymarket cross-check */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
        <div className="sm:col-span-7 space-y-1">
          <label
            htmlFor="my-forecast-note"
            className="text-xs font-semibold text-base-content block"
          >
            예측 근거 메모 (선택 · 공유 링크에 포함)
          </label>
          <input
            id="my-forecast-note"
            type="text"
            maxLength={120}
            value={activeDisplayForecast.note ?? ""}
            onChange={(e) => handleNoteChange(e.target.value)}
            placeholder="예: 전력망 인허가 병목으로 AGI는 2028년 중반 예상"
            className="w-full min-h-11 px-3 rounded-xl border border-base-content/15 bg-base-100 text-xs text-base-content focus:outline-2 focus:outline-primary"
          />
        </div>

        {predictionMarkets.length > 0 && (
          <div className="sm:col-span-5 space-y-1 text-xs">
            <p className="font-semibold text-base-content">
              Polymarket 실시간 대조
            </p>
            <ul className="space-y-1">
              {predictionMarkets.slice(0, 2).map((m) => (
                <li
                  key={m.id}
                  className="flex items-baseline justify-between gap-2"
                >
                  <span
                    className="truncate"
                    style={{ color: "var(--label-secondary)" }}
                  >
                    {m.titleKo}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-base-content shrink-0">
                    {m.yesProbabilityPercent}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

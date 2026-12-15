"use client";

import React, { Suspense, use, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { IconXMark, IconDocument } from "@/components/ui/icons";
import { ModalShell, type ModalShellHandle } from "@/components/ui/ModalShell";
import { triggerHaptic } from "@/lib/haptics";
import { INCIDENT_CASE_FILES } from "@/lib/data/eventHorizonData";

function PreviewModalSkeleton() {
  return (
    <div
      className="space-y-4 animate-pulse"
      aria-busy="true"
      aria-label="교차검증 기록 불러오는 중"
    >
      <h3 id="modal-preview-title" className="sr-only">
        교차검증 기록 불러오는 중
      </h3>
      <div className="space-y-2 pb-4 border-b border-base-content/10">
        <div className="h-4 w-36 rounded-lg bg-base-content/10" />
        <div className="h-6 w-3/4 rounded-lg bg-base-content/10" />
        <div className="h-3.5 w-1/2 rounded-lg bg-base-content/10" />
      </div>
      <div className="h-20 rounded-2xl bg-base-content/10" />
      <div className="h-20 rounded-2xl bg-base-content/10" />
    </div>
  );
}

function InterceptedPreviewModalContent({
  params,
  onRequestClose,
}: {
  params: Promise<{ id: string }>;
  onRequestClose: () => void;
}) {
  const { id } = use(params);
  const caseFile = INCIDENT_CASE_FILES.find((c) => c.id === id);

  if (!caseFile) {
    return (
      <div className="space-y-4">
        <div className="pb-3 border-b border-base-content/10">
          <h3
            id="modal-preview-title"
            className="text-lg font-bold tracking-tight text-base-content"
          >
            항목 상세 프리뷰 ({id})
          </h3>
          <p
            className="text-xs mt-0.5"
            style={{ color: "var(--label-secondary)" }}
          >
            라우트 인터셉션 모달 (/preview/{id})
          </p>
        </div>

        <p
          className="text-xs leading-relaxed"
          style={{ color: "var(--label-secondary)" }}
        >
          요청한 기록 항목을 찾을 수 없거나 일반 프리뷰 경로입니다.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1 pb-4 border-b border-base-content/10">
        <div className="flex items-center gap-2 text-xs">
          <IconDocument
            className="w-4 h-4 text-accent-primary"
            aria-hidden="true"
          />
          <span className="font-mono font-semibold text-base-content/75">
            {caseFile.caseCode}
          </span>
          <span style={{ color: "var(--label-secondary)" }}>
            {caseFile.statusLabel}
          </span>
        </div>
        <h3
          id="modal-preview-title"
          className="text-lg font-extrabold tracking-tight text-base-content leading-snug"
        >
          {caseFile.title}
        </h3>
        <p className="text-xs" style={{ color: "var(--label-secondary)" }}>
          개설일 {caseFile.openedDate} · 발원{" "}
          {caseFile.originatorHandles.join(", ")}
        </p>
      </div>

      <div className="space-y-4 text-sm leading-relaxed text-base-content">
        <div className="space-y-1">
          <p className="text-xs font-bold text-base-content">최초 주장 요약</p>
          <p
            className="text-xs leading-relaxed"
            style={{ color: "var(--label-secondary)" }}
          >
            {caseFile.claimSummary}
          </p>
        </div>

        <div className="pt-3 border-t border-base-content/10 space-y-1">
          <p className="text-xs font-bold text-base-content">교차 검증 결과</p>
          <p className="text-xs leading-relaxed text-base-content">
            {caseFile.findingSummary}
          </p>
        </div>

        <div className="pt-3 border-t border-base-content/10 space-y-2">
          <p className="text-xs font-bold text-base-content">검증 타임라인</p>
          <ol className="space-y-2 border-s border-base-content/15 ps-3.5 text-xs">
            {caseFile.timelineLogs.map((log, idx) => (
              <li key={idx} className="space-y-0.5">
                <span className="font-mono font-semibold text-base-content block">
                  {log.date}
                </span>
                <span style={{ color: "var(--label-secondary)" }}>
                  {log.event}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="pt-2 flex justify-end">
        <button
          type="button"
          onClick={onRequestClose}
          className="min-h-11 px-4 rounded-2xl text-xs font-semibold bg-primary text-primary-content pst-press cursor-pointer"
        >
          기록 닫기
        </button>
      </div>
    </div>
  );
}

export default function InterceptedPreviewModal({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const modalRef = useRef<ModalShellHandle | null>(null);

  const navigateBack = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  }, [router]);

  const handleRequestClose = useCallback(() => {
    triggerHaptic("light");
    void modalRef.current?.close();
  }, []);

  return (
    <ModalShell
      ref={modalRef}
      isOpen={true}
      onClose={navigateBack}
      ariaLabelledBy="modal-preview-title"
      ariaLabel="교차검증 상세 프리뷰"
      panelClassName="liquid-glass-elevated border border-base-content/15 shadow-2xl sm:max-w-xl"
    >
      {/* Persistent Header with Keyboard-Focusable Close Button Outside <Suspense> */}
      <div
        className="pst-sheet-header flex items-center justify-between gap-3 px-5 pt-4 pb-3 sm:px-7 sm:pt-5 border-b"
        style={{ borderColor: "var(--separator)" }}
      >
        <span
          className="text-xs font-semibold tracking-tight"
          style={{ color: "var(--label-secondary)" }}
        >
          교차검증 상세 기록
        </span>
        <button
          type="button"
          onClick={handleRequestClose}
          aria-label="교차검증 기록 모달 닫기"
          className="pst-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base-content/75 transition-colors hover:bg-base-content/5 hover:text-base-content cursor-pointer"
        >
          <IconXMark className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Modal Body */}
      <div
        data-sheet-body=""
        className="pst-sheet-body px-5 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:px-7 sm:py-6 select-text"
      >
        <Suspense fallback={<PreviewModalSkeleton />}>
          <InterceptedPreviewModalContent
            params={params}
            onRequestClose={handleRequestClose}
          />
        </Suspense>
      </div>
    </ModalShell>
  );
}

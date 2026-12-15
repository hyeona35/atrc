"use client";

import React, { useCallback, useId, useRef, useState } from "react";
import { triggerHaptic } from "@/lib/haptics";
import { IconXMark } from "./icons";
import { ModalShell, type ModalShellHandle } from "./ModalShell";

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  /** Accessible dialog name fallback when `title` is omitted. */
  ariaLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  dismissThreshold?: number; // px downward before dismissing
  className?: string;
}

export function BottomSheet({
  isOpen,
  onClose,
  title,
  description,
  ariaLabel,
  children,
  footer,
  dismissThreshold = 80,
  className = "",
}: BottomSheetProps) {
  const modalRef = useRef<ModalShellHandle | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const dragModeRef = useRef<"pointer" | "touch" | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const isInsideBodyRef = useRef<boolean>(false);
  const startYRef = useRef<number | null>(null);
  const currentYRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);

  const [translateY, setTranslateY] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const titleId = useId();
  const descriptionId = useId();

  const handleClose = useCallback(() => {
    setTranslateY(0);
    setIsDragging(false);
    void modalRef.current?.close();
  }, []);

  const completeDragGesture = useCallback(() => {
    if (startYRef.current === null) return;
    const deltaY = currentYRef.current;
    const duration = Date.now() - startTimeRef.current;
    const velocityPxPerSec = (deltaY / Math.max(1, duration)) * 1000;
    // Apple Fluid Interfaces: Exponential decay momentum projection (WWDC 2018)
    const decelerationRate = 0.998;
    const projectedDistance =
      ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
    const projectedEndpoint = deltaY + projectedDistance;

    dragModeRef.current = null;
    dragPointerIdRef.current = null;
    startYRef.current = null;
    currentYRef.current = 0;
    isInsideBodyRef.current = false;
    setIsDragging(false);

    if (
      deltaY > dismissThreshold ||
      projectedEndpoint > 180 ||
      (velocityPxPerSec > 400 && deltaY > 25)
    ) {
      triggerHaptic("medium");
      setTranslateY(0);
      handleClose();
    } else {
      if (deltaY > 6) {
        triggerHaptic("light");
      }
      setTranslateY(0);
    }
  }, [dismissThreshold, handleClose]);

  const applyDragDelta = (deltaY: number) => {
    if (deltaY < 0) {
      const overshoot = -deltaY;
      const dimension = 400;
      const resisted =
        (overshoot * dimension * 0.55) / (dimension + 0.55 * overshoot);
      currentYRef.current = -resisted;
      setTranslateY(-resisted);
    } else {
      currentYRef.current = deltaY;
      setTranslateY(deltaY);
    }
  };

  const handleChromePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button > 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest("button, a, input, select, textarea")) {
      return;
    }
    dragModeRef.current = "pointer";
    dragPointerIdRef.current = e.pointerId;
    isInsideBodyRef.current = false;
    startYRef.current = e.clientY;
    currentYRef.current = 0;
    startTimeRef.current = Date.now();
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  };

  const handleChromePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (
      dragModeRef.current !== "pointer" ||
      dragPointerIdRef.current !== e.pointerId ||
      startYRef.current === null
    ) {
      return;
    }
    applyDragDelta(e.clientY - startYRef.current);
  };

  const handleChromePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (
      dragModeRef.current !== "pointer" ||
      dragPointerIdRef.current !== e.pointerId
    ) {
      return;
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release failures
    }
    completeDragGesture();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragModeRef.current === "pointer" || e.touches.length !== 1) return;
    const target = e.target as Node | null;
    const isInsideBody = Boolean(
      bodyRef.current && target && bodyRef.current.contains(target)
    );
    dragModeRef.current = "touch";
    isInsideBodyRef.current = isInsideBody;
    startYRef.current = e.touches[0].clientY;
    currentYRef.current = 0;
    startTimeRef.current = Date.now();
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragModeRef.current !== "touch" || startYRef.current === null) return;
    const deltaY = e.touches[0].clientY - startYRef.current;
    if (
      isInsideBodyRef.current &&
      bodyRef.current &&
      bodyRef.current.scrollTop > 0
    ) {
      return;
    }
    if (isInsideBodyRef.current && deltaY <= 0) {
      return;
    }
    setIsDragging(true);
    applyDragDelta(deltaY);
  };

  const handleTouchEnd = () => {
    if (dragModeRef.current !== "touch") return;
    completeDragGesture();
  };

  const hasHeaderText = Boolean(title || description);

  return (
    <ModalShell
      ref={modalRef}
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={title ? titleId : undefined}
      ariaLabel={!title ? ariaLabel ?? "바텀 시트" : undefined}
      ariaDescribedBy={description ? descriptionId : undefined}
      dialogClassName="select-none"
      panelClassName={`pst-sheet-tall liquid-glass-elevated border border-base-content/15 shadow-2xl sm:max-w-lg ${className}`}
      panelStyle={
        isDragging || translateY !== 0
          ? { transform: `translateY(${translateY}px)` }
          : undefined
      }
      panelProps={{
        "data-dragging": isDragging ? "true" : undefined,
        onTouchStart: handleTouchStart,
        onTouchMove: handleTouchMove,
        onTouchEnd: handleTouchEnd,
        onTouchCancel: handleTouchEnd,
      }}
    >
      {/* Pill Drag Handle for Mobile Intuitive Affordance */}
      <div
        onPointerDown={handleChromePointerDown}
        onPointerMove={handleChromePointerMove}
        onPointerUp={handleChromePointerUp}
        onPointerCancel={handleChromePointerUp}
        className="pst-sheet-header pt-3 pb-1.5 flex justify-center cursor-grab active:cursor-grabbing touch-none sm:hidden"
        aria-hidden="true"
      >
        <span className="w-11 h-1.5 rounded-full bg-base-content/25" />
      </div>

      {/* Sheet Header (always renders a keyboard-focusable close button) */}
      <div
        onPointerDown={handleChromePointerDown}
        onPointerMove={handleChromePointerMove}
        onPointerUp={handleChromePointerUp}
        onPointerCancel={handleChromePointerUp}
        className={
          hasHeaderText
            ? "pst-sheet-header flex items-center justify-between gap-3 px-5 pt-2 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4 border-b"
            : "pst-sheet-header flex items-center justify-end px-4 pt-2 pb-1 sm:px-5 sm:pt-3"
        }
        style={hasHeaderText ? { borderColor: "var(--separator)" } : undefined}
      >
        {hasHeaderText && (
          <div className="min-w-0">
            {title && (
              <h2
                id={titleId}
                className="text-base sm:text-lg font-bold tracking-tight text-base-content break-keep"
              >
                {title}
              </h2>
            )}
            {description && (
              <p
                id={descriptionId}
                className="text-xs sm:text-sm font-medium mt-0.5 break-keep"
                style={{ color: "var(--label-secondary)" }}
              >
                {description}
              </p>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={handleClose}
          aria-label="닫기"
          className="pst-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base-content/70 transition-colors hover:bg-base-content/5 hover:text-base-content cursor-pointer"
        >
          <IconXMark className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Sheet Body */}
      <div
        ref={bodyRef}
        data-sheet-body=""
        className={
          footer
            ? "pst-sheet-body px-5 py-4 sm:px-6 sm:py-5 select-text"
            : "pst-sheet-body px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-5 select-text"
        }
      >
        {children}
      </div>

      {/* Optional Sticky Footer */}
      {footer && (
        <div
          className="pst-sheet-footer border-t px-5 pt-3.5 sm:px-6"
          style={{ borderColor: "var(--separator)" }}
        >
          {footer}
        </div>
      )}
    </ModalShell>
  );
}

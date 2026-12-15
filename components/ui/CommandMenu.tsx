"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  IconSearch,
  IconGrid,
  IconCompass,
  IconSliders,
  IconLayers,
  IconBellShield,
  IconMoon,
  IconSun,
  IconXMark,
} from "./icons";
import { triggerHaptic } from "@/lib/haptics";
import { ModalShell, type ModalShellHandle } from "./ModalShell";

export interface CommandMenuItem {
  id: string;
  title: string;
  subtitle?: string;
  category: string;
  icon: React.ReactNode;
  onSelect: () => void;
  keywords?: string[];
  /** When true, only shown once user types a search query so initial menu stays crisp. */
  searchOnly?: boolean;
}

export interface CommandMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSection: (sectionId: string) => void;
  theme: "light" | "dark";
  onToggleTheme: (isDark: boolean) => void;
  customItems?: CommandMenuItem[];
}

export function CommandMenu({
  isOpen,
  onClose,
  onSelectSection,
  theme,
  onToggleTheme,
  customItems,
}: CommandMenuProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  const listboxId = useId();
  const optionIdPrefix = useId();

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setQuery("");
      setSelectedIndex(0);
    }
  }

  const modalRef = useRef<ModalShellHandle | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleClose = useCallback(() => {
    void modalRef.current?.close();
  }, []);

  const handleSelectItem = useCallback((item: CommandMenuItem) => {
    triggerHaptic("selection");
    void modalRef.current?.close({ immediate: true });
    queueMicrotask(() => {
      item.onSelect();
    });
  }, []);

  const handleQueryChange = (val: string) => {
    setQuery(val);
    setSelectedIndex(0);
  };

  const defaultItems: CommandMenuItem[] = [
    {
      id: "sec-overview",
      title: "관측 요약으로 이동",
      category: "화면 이동",
      icon: <IconGrid className="w-4 h-4" />,
      onSelect: () => onSelectSection("overview"),
      keywords: ["overview", "home", "메인", "요약"],
    },
    {
      id: "sec-signals",
      title: "실시간 검증 시그널",
      category: "화면 이동",
      icon: <IconCompass className="w-4 h-4" />,
      onSelect: () => onSelectSection("signals"),
      keywords: ["signals", "시그널", "뉴스"],
    },
    {
      id: "sec-models",
      title: "프론티어 지능 및 벤치마크",
      category: "화면 이동",
      icon: <IconLayers className="w-4 h-4" />,
      onSelect: () => onSelectSection("models"),
      keywords: ["models", "모델", "벤치마크"],
    },
    {
      id: "sec-macro",
      title: "거시경제 · 미래 마일스톤",
      category: "화면 이동",
      icon: <IconSliders className="w-4 h-4" />,
      onSelect: () => onSelectSection("macro"),
      keywords: ["macro", "거시", "미래"],
    },
    {
      id: "sec-x",
      title: "주요 인물 X 피드",
      category: "화면 이동",
      icon: <IconBellShield className="w-4 h-4" />,
      onSelect: () => onSelectSection("x-feed"),
      keywords: ["x", "twitter", "트위터", "인물"],
    },
  ];

  const themeItem: CommandMenuItem = {
    id: "theme-toggle",
    title: theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환",
    category: "테마 및 설정",
    icon:
      theme === "dark" ? (
        <IconSun className="w-4 h-4" />
      ) : (
        <IconMoon className="w-4 h-4" />
      ),
    onSelect: () => onToggleTheme(theme !== "dark"),
    keywords: ["theme", "dark", "light", "모드"],
  };

  const items: CommandMenuItem[] = customItems
    ? [...customItems, themeItem]
    : [...defaultItems, themeItem];

  const trimmed = query.trim().toLowerCase();
  const filtered = items
    .filter((item) => {
      if (!trimmed) return !item.searchOnly;
      return (
        item.title.toLowerCase().includes(trimmed) ||
        (item.subtitle?.toLowerCase().includes(trimmed) ?? false) ||
        item.category.toLowerCase().includes(trimmed) ||
        item.keywords?.some((k) => k.toLowerCase().includes(trimmed))
      );
    })
    .slice(0, trimmed ? 24 : 16);

  const activeIndex =
    filtered.length > 0 ? Math.min(selectedIndex, filtered.length - 1) : 0;
  const activeOptionId =
    filtered.length > 0
      ? `${optionIdPrefix}-item-${filtered[activeIndex].id}`
      : undefined;

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(
        (prev) =>
          (prev - 1 + Math.max(1, filtered.length)) %
          Math.max(1, filtered.length)
      );
    } else if (e.key === "Enter") {
      if (e.target instanceof HTMLButtonElement) {
        return;
      }
      e.preventDefault();
      const current = filtered[activeIndex];
      if (current) {
        handleSelectItem(current);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleClose();
    }
  };

  return (
    <ModalShell
      ref={modalRef}
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="통합 검색 및 커맨드 메뉴"
      initialFocusRef={inputRef}
      dialogClassName="pst-sheet-command select-none"
      panelClassName="liquid-glass-elevated border border-base-content/15 shadow-2xl sm:max-w-lg"
      panelProps={{
        onKeyDown: handleKeyDown,
      }}
    >
      {/* Search Input Bar (WAI-ARIA Combobox) */}
      <div
        className="pst-sheet-header flex items-center gap-2.5 ps-4 pe-1.5 py-1.5 border-b"
        style={{ borderColor: "var(--separator)" }}
      >
        <IconSearch
          className="w-5 h-5 text-base-content/50 shrink-0"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          role="combobox"
          aria-label="시그널, 모델, 인물 및 메뉴 통합 검색"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          placeholder="시그널 · 모델 · 인물 · 메뉴 통합 검색…"
          className="w-full min-h-11 bg-transparent border-0 outline-none p-0 text-sm font-semibold text-base-content placeholder:text-base-content/40 focus:ring-0"
        />
        <button
          type="button"
          onClick={handleClose}
          aria-label="통합 검색 닫기"
          className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-2xl pst-press text-base-content/60 hover:text-base-content hover:bg-base-content/5 cursor-pointer shrink-0"
        >
          <IconXMark className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Command Menu Results List */}
      <div
        data-sheet-body=""
        className="pst-sheet-body p-2 sm:max-h-96"
      >
        <div
          id={listboxId}
          role="listbox"
          aria-label="통합 검색 결과"
          className="space-y-1"
        >
          {filtered.map((item, idx) => {
            const isSelected = idx === activeIndex;
            const optionId = `${optionIdPrefix}-item-${item.id}`;
            return (
              <button
                key={item.id}
                id={optionId}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                onClick={() => handleSelectItem(item)}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full min-h-11 flex items-center justify-between gap-2 px-3 py-2 rounded-2xl text-start text-xs font-semibold transition-all duration-150 cursor-pointer ${
                  isSelected
                    ? "bg-primary/14 text-accent-primary ring-1 ring-primary/30"
                    : "text-base-content hover:bg-base-content/6"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0">{item.icon}</span>
                  <span className="min-w-0">
                    <span className="block truncate">{item.title}</span>
                    {item.subtitle && (
                      <span className="block truncate text-[11px] font-normal opacity-65">
                        {item.subtitle}
                      </span>
                    )}
                  </span>
                </span>
                <span className="text-[11px] font-normal opacity-60 shrink-0 ps-2">
                  {item.category}
                </span>
              </button>
            );
          })}
        </div>

        {filtered.length === 0 && (
          <p
            role="status"
            className="py-8 text-center text-xs font-medium text-base-content/50"
          >
            일치하는 시그널, 모델, 인물 또는 명령이 없습니다
          </p>
        )}
      </div>

      <div
        className="pst-sheet-footer px-4 pt-2 border-t flex items-center justify-between text-[11px] font-medium opacity-60"
        style={{ borderColor: "var(--separator)" }}
      >
        <span>
          {trimmed
            ? `${filtered.length}건 검색됨`
            : "시그널·모델·인물 이름으로도 검색 가능"}
        </span>
        <span>ESC 닫기</span>
      </div>
    </ModalShell>
  );
}

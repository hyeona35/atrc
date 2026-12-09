"use client";

import React, { useState } from "react";
import { triggerHaptic } from "@/lib/haptics";
import { sanitizeUserTags, updateSavedItemAnnotation } from "@/lib/storage/atrcStore";

const PRESET_TAGS = ["핵심근거", "반론", "모델비교", "실무적용", "투자·거시"] as const;

export interface SavedItemNoteEditorProps {
  kind: "signal" | "social" | "model";
  id: string;
  initialNote?: string;
  initialTags?: string[];
  onSaved: () => void;
  onClose: () => void;
}

export function SavedItemNoteEditor({
  kind,
  id,
  initialNote = "",
  initialTags = [],
  onSaved,
  onClose,
}: SavedItemNoteEditorProps) {
  const [note, setNote] = useState<string>(initialNote);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [customTag, setCustomTag] = useState<string>("");

  const toggleTag = (tag: string) => {
    triggerHaptic("selection");
    setTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      return sanitizeUserTags([...prev, tag]);
    });
  };

  const handleAddCustomTag = () => {
    const clean = customTag.replace(/^#/, "").trim();
    if (!clean) return;
    triggerHaptic("selection");
    setTags((prev) => sanitizeUserTags([...prev, clean]));
    setCustomTag("");
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    triggerHaptic("light");
    const mergedTags = customTag.trim()
      ? sanitizeUserTags([...tags, customTag])
      : tags;
    updateSavedItemAnnotation(kind, id, {
      userNote: note,
      userTags: mergedTags,
    });
    onSaved();
  };

  return (
    <form
      onSubmit={handleSave}
      className="mt-3 pt-3 border-t border-base-content/10 space-y-3 text-xs"
    >
      <div className="space-y-1.5">
        <label
          htmlFor={`saved-note-${kind}-${id}`}
          className="font-semibold text-base-content block"
        >
          개인 연구 메모 (최대 280자)
        </label>
        <textarea
          id={`saved-note-${kind}-${id}`}
          rows={2}
          maxLength={280}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="왜 이 항목을 보관했는지, 어떤 가설과 연결되는지 메모해 두세요."
          className="w-full min-h-[72px] p-3 rounded-2xl bg-base-100 border border-base-content/15 text-xs text-base-content placeholder:text-base-content/45 focus:outline-none focus:border-primary"
        />
      </div>

      <div className="space-y-2">
        <p className="font-semibold text-base-content">태그 (최대 5개)</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_TAGS.map((tag) => {
            const active = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTag(tag)}
                className={`min-h-11 px-3 rounded-2xl text-xs font-semibold border transition-colors pst-press cursor-pointer ${
                  active
                    ? "border-primary/50 bg-primary/10 text-primary"
                    : "border-base-content/12 text-base-content/70 hover:text-base-content"
                }`}
              >
                #{tag}
              </button>
            );
          })}
          {tags
            .filter((t) => !(PRESET_TAGS as readonly string[]).includes(t))
            .map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className="min-h-11 px-3 rounded-2xl text-xs font-semibold border border-primary/50 bg-primary/10 text-primary pst-press cursor-pointer"
                title="클릭하여 태그 제거"
              >
                #{tag} ×
              </button>
            ))}
        </div>

        <div className="flex items-center gap-2 max-w-sm">
          <input
            type="text"
            value={customTag}
            onChange={(e) => setCustomTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomTag();
              }
            }}
            placeholder="직접 태그 입력 (예: HBM4)"
            aria-label="직접 태그 입력"
            className="flex-1 min-h-11 px-3 rounded-2xl bg-base-100 border border-base-content/15 text-xs text-base-content placeholder:text-base-content/45 focus:outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={handleAddCustomTag}
            disabled={!customTag.trim() || tags.length >= 5}
            className="min-h-11 px-3.5 rounded-2xl border border-base-content/15 text-xs font-semibold text-base-content hover:bg-base-content/5 disabled:opacity-40 pst-press cursor-pointer"
          >
            추가
          </button>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            triggerHaptic("light");
            onClose();
          }}
          className="min-h-11 px-3.5 rounded-2xl text-xs font-semibold text-base-content/70 hover:text-base-content pst-press cursor-pointer"
        >
          취소
        </button>
        <button
          type="submit"
          className="min-h-11 px-4 rounded-2xl bg-primary text-primary-content text-xs font-semibold pst-press cursor-pointer"
        >
          메모 저장
        </button>
      </div>
    </form>
  );
}

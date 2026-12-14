"use client";

import React, { useId, useState } from "react";
import { Button } from "@/components/ui";
import { IconPlus, IconXMark } from "@/components/ui/icons";
import { triggerHaptic } from "@/lib/haptics";
import {
  MAX_NOTE_LENGTH,
  MAX_TAGS_PER_ITEM,
  PRESET_RESEARCH_TAGS,
} from "@/lib/storage/atrcStore";

export interface SavedItemAnnotationEditorProps {
  itemTitle: string;
  initialNote?: string;
  initialTags?: string[];
  onSave: (next: { note: string; tags: string[] }) => void;
  onCancel: () => void;
}

export function SavedItemAnnotationEditor({
  itemTitle,
  initialNote = "",
  initialTags = [],
  onSave,
  onCancel,
}: SavedItemAnnotationEditorProps) {
  const noteId = useId();
  const tagId = useId();
  const [note, setNote] = useState<string>(initialNote);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [tagInput, setTagInput] = useState<string>("");

  const addTag = (raw: string) => {
    const cleaned = raw.replace(/^#+/, "").trim().replace(/\s+/g, " ").slice(0, 20);
    if (!cleaned) return;
    setTags((prev) => {
      if (prev.length >= MAX_TAGS_PER_ITEM) return prev;
      if (prev.some((t) => t.toLowerCase() === cleaned.toLowerCase())) return prev;
      triggerHaptic("selection");
      return [...prev, cleaned];
    });
    setTagInput("");
  };

  const removeTag = (target: string) => {
    triggerHaptic("light");
    setTags((prev) => prev.filter((t) => t !== target));
  };

  const togglePresetTag = (preset: string) => {
    const exists = tags.some((t) => t.toLowerCase() === preset.toLowerCase());
    if (exists) {
      removeTag(
        tags.find((t) => t.toLowerCase() === preset.toLowerCase()) ?? preset
      );
    } else {
      addTag(preset);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let finalTags = tags;
    const pending = tagInput.replace(/^#+/, "").trim().replace(/\s+/g, " ").slice(0, 20);
    if (
      pending &&
      finalTags.length < MAX_TAGS_PER_ITEM &&
      !finalTags.some((t) => t.toLowerCase() === pending.toLowerCase())
    ) {
      finalTags = [...finalTags, pending];
    }
    triggerHaptic("medium");
    onSave({ note: note.trim(), tags: finalTags });
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={`${itemTitle} 연구 메모 및 태그 편집`}
      className="mt-3 p-4 rounded-2xl bg-base-200/45 border border-base-content/10 space-y-4"
    >
      {/* Research Note Field */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={noteId}
            className="text-xs font-bold text-base-content"
          >
            개인 연구 메모
          </label>
          <span
            className="text-[11px] font-mono tabular-nums"
            style={{ color: "var(--label-secondary)" }}
          >
            {note.length}/{MAX_NOTE_LENGTH}
          </span>
        </div>
        <textarea
          id={noteId}
          name="research_note"
          rows={3}
          maxLength={MAX_NOTE_LENGTH}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="핵심 인사이트, 후속 검증 포인트, 개인 해석을 남겨 보세요…"
          className="w-full rounded-2xl border border-base-content/15 bg-base-100/80 px-3.5 py-2.5 text-base sm:text-sm text-base-content leading-relaxed placeholder:text-base-content/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary resize-y"
        />
      </div>

      {/* Tag Input + Quick Presets */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={tagId}
            className="text-xs font-bold text-base-content"
          >
            분류 태그 ({tags.length}/{MAX_TAGS_PER_ITEM})
          </label>
          <span
            className="text-[11px]"
            style={{ color: "var(--label-secondary)" }}
          >
            Enter 또는 프리셋 클릭으로 추가
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            id={tagId}
            name="research_tag"
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.nativeEvent.isComposing) return;
                e.preventDefault();
                addTag(tagInput);
              }
            }}
            disabled={tags.length >= MAX_TAGS_PER_ITEM}
            placeholder={
              tags.length >= MAX_TAGS_PER_ITEM
                ? "최대 태그 개수에 도달했습니다"
                : "직접 입력 (예: SWE-Bench, 전력망)"
            }
            enterKeyHint="done"
            autoComplete="off"
            spellCheck={false}
            className="flex-1 min-h-11 rounded-2xl border border-base-content/15 bg-base-100/80 px-3.5 text-base sm:text-sm text-base-content placeholder:text-base-content/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!tagInput.trim() || tags.length >= MAX_TAGS_PER_ITEM}
            onClick={() => addTag(tagInput)}
            className="min-h-11 px-3.5 rounded-2xl border border-base-content/15 text-xs font-semibold inline-flex items-center gap-1 text-base-content hover:bg-base-content/5 disabled:opacity-40 pst-press shrink-0"
          >
            <IconPlus className="w-3.5 h-3.5" />
            <span>태그 추가</span>
          </button>
        </div>

        {/* Active Tags */}
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 ps-2.5 pe-1 rounded-2xl bg-primary/12 text-xs font-mono font-semibold text-primary border border-primary/25"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  aria-label={`${tag} 태그 제거`}
                  onClick={() => removeTag(tag)}
                  className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-xl hover:bg-primary/15 pst-press"
                >
                  <IconXMark className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Quick Preset Tags */}
        <div
          role="group"
          aria-label="추천 연구 태그"
          className="flex flex-wrap items-center gap-1.5 pt-0.5"
        >
          {PRESET_RESEARCH_TAGS.map((preset) => {
            const active = tags.some(
              (t) => t.toLowerCase() === preset.toLowerCase()
            );
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                disabled={!active && tags.length >= MAX_TAGS_PER_ITEM}
                onClick={() => togglePresetTag(preset)}
                className={`min-h-11 px-3 rounded-2xl text-xs font-semibold border transition-colors pst-press disabled:opacity-40 ${
                  active
                    ? "bg-primary text-primary-content border-primary"
                    : "border-base-content/12 text-base-content/75 hover:text-base-content hover:bg-base-content/5"
                }`}
              >
                #{preset}
              </button>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-base-content/10">
        <button
          type="button"
          onClick={() => {
            triggerHaptic("light");
            onCancel();
          }}
          className="min-h-11 px-4 rounded-2xl text-xs font-semibold text-base-content/75 hover:text-base-content hover:bg-base-content/5 pst-press"
        >
          취소
        </button>
        <Button type="submit" variant="primary" size="sm">
          메모 · 태그 저장
        </Button>
      </div>
    </form>
  );
}

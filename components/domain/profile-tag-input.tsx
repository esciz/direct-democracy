"use client";

import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";

import { PREDEFINED_PROFILE_TAG_OPTIONS, PROFILE_TAG_CATEGORY_OPTIONS, getProfileTagCategoryLabel } from "@/lib/profile/options";
import type { ProfileTagCategory, ProfileTagSummary } from "@/types/domain";

type ProfileTagInputProps = {
  inputName: string;
  tags: ProfileTagSummary[];
  maxItems?: number;
};

type RowState = {
  category: ProfileTagCategory | "";
  option: string;
  custom: string;
  isPublic: boolean;
};

function buildInitialRows(tags: ProfileTagSummary[], maxItems: number): RowState[] {
  const visibleRows = Math.min(maxItems, Math.max(1, tags.length + (tags.length < maxItems ? 1 : 0)));
  return Array.from({ length: visibleRows }, (_, index) => {
    const tag = tags[index];

    if (!tag) {
      return { category: "", option: "", custom: "", isPublic: false };
    }

    const options = PREDEFINED_PROFILE_TAG_OPTIONS[tag.category] ?? [];

    return tag.isCustom || !options.includes(tag.value)
      ? { category: tag.category, option: "__custom__", custom: tag.value, isPublic: tag.isPublic }
      : { category: tag.category, option: tag.value, custom: "", isPublic: tag.isPublic };
  });
}

export function ProfileTagInput({ inputName, tags, maxItems = 6 }: ProfileTagInputProps) {
  const [rows, setRows] = useState<RowState[]>(() => buildInitialRows(tags, maxItems));

  const serializedValue = useMemo(
    () =>
      JSON.stringify(
        rows.flatMap((row) => {
          if (!row.category) {
            return [];
          }

          const value = row.option === "__custom__" ? row.custom.trim() : row.option.trim();

          if (!value) {
            return [];
          }

          return [
            {
              category: row.category,
              value,
              isCustom: row.option === "__custom__",
              isPublic: row.isPublic,
            },
          ];
        }),
      ),
    [rows],
  );

  return (
    <div className="min-w-0">
      <div>
        <p className="text-sm font-semibold text-[color:var(--dd-text)]">About you</p>
        <p className="mt-1 text-xs leading-5 text-[color:var(--dd-muted)]">Optional. Add only what you want to share.</p>
      </div>
      <input type="hidden" name={inputName} value={serializedValue} />
      <div className="mt-3 divide-y divide-[color:var(--dd-border)] border-y border-[color:var(--dd-border)]">
        {rows.map((row, index) => {
          const options = row.category ? PREDEFINED_PROFILE_TAG_OPTIONS[row.category] : [];

          return (
            <div key={`${inputName}-${index}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_2rem] gap-2 py-2.5">
              <div className="grid min-w-0 gap-2 md:grid-cols-[minmax(7rem,0.9fr)_minmax(0,1.3fr)_auto]">
                <select
                  value={row.category}
                  onChange={(event) => {
                    const nextCategory = event.target.value as ProfileTagCategory | "";
                    const nextRows = [...rows];
                    nextRows[index] = {
                      category: nextCategory,
                      option: "",
                      custom: "",
                      isPublic: row.isPublic,
                    };
                    setRows(nextRows);
                  }}
                  className="dd-input min-w-0 w-full px-3 text-base disabled:opacity-65 sm:text-sm"
                  aria-label={`Select category for tag ${index + 1}`}
                >
                  <option value="">Choose category</option>
                  {PROFILE_TAG_CATEGORY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <div className={row.option === "__custom__" ? "grid min-w-0 gap-2" : "min-w-0"}>
                  <select
                    value={row.option}
                    onChange={(event) => {
                      const nextRows = [...rows];
                      nextRows[index] = {
                        ...row,
                        option: event.target.value,
                        custom: event.target.value === "__custom__" ? row.custom : "",
                      };
                      setRows(nextRows);
                    }}
                    disabled={!row.category}
                    className="dd-input min-w-0 w-full px-3 text-base disabled:opacity-65 sm:text-sm"
                    aria-label={
                      row.category
                        ? `Select a ${getProfileTagCategoryLabel(row.category).toLowerCase()} tag`
                        : `Select a tag option`
                    }
                  >
                    <option value="">{row.category ? "Select an option" : "Choose a category first"}</option>
                    {options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                    <option value="__custom__">Other / Custom</option>
                  </select>
                  {row.option === "__custom__" ? (
                    <input
                      value={row.custom}
                      onChange={(event) => {
                        const nextRows = [...rows];
                        nextRows[index] = {
                          ...row,
                          option: "__custom__",
                          custom: event.target.value,
                        };
                        setRows(nextRows);
                      }}
                      placeholder="Write in your own"
                      className="dd-input min-w-0 w-full px-3 text-base disabled:opacity-65 sm:text-sm"
                    />
                  ) : null}
                </div>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-[color:var(--dd-border)] px-2.5 text-xs font-semibold text-[color:var(--dd-muted)] transition hover:border-white/20 hover:text-[color:var(--dd-text)]">
                  <input
                    type="checkbox"
                    checked={row.isPublic}
                    onChange={(event) => {
                      const nextRows = [...rows];
                      nextRows[index] = { ...row, isPublic: event.target.checked };
                      setRows(nextRows);
                    }}
                    className="size-4 rounded accent-[var(--dd-action)]"
                  />
                  Public
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (rows.length === 1) {
                    setRows([{ category: "", option: "", custom: "", isPublic: false }]);
                    return;
                  }
                  setRows(rows.filter((_, rowIndex) => rowIndex !== index));
                }}
                className="flex h-10 w-8 items-center justify-center rounded-md text-[color:var(--dd-muted)] transition hover:bg-white/[0.06] hover:text-[color:var(--dd-text)]"
                aria-label={`Remove profile detail ${index + 1}`}
              >
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
      {rows.length < maxItems ? (
        <button
          type="button"
          onClick={() => setRows([...rows, { category: "", option: "", custom: "", isPublic: false }])}
          className="dd-button-secondary mt-2 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[color:var(--dd-blue)] transition hover:bg-cyan-300/10"
        >
          <Plus size={14} />
          Add a detail
        </button>
      ) : null}
    </div>
  );
}

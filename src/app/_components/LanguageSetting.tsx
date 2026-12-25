"use client";

import { setLanguage, useLanguage } from "@/lib/storage";
import { LANGUAGE_OPTIONS, useI18n } from "@/lib/i18n";

/** Two large choices that switch the whole interface at once. */
export function LanguageSetting({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const language = useLanguage();

  return (
    <fieldset className={compact ? "" : "rounded-[var(--radius-xl)] border border-border bg-surface p-5"}>
      <legend className={compact ? "sr-only" : "float-left mb-3 w-full text-base font-bold text-text-primary"} style={compact ? undefined : { fontFamily: "var(--font-display)" }}>
        {t("settings.language")}
      </legend>
      <div className="clear-both grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("settings.language")}>
        {LANGUAGE_OPTIONS.map((option) => {
          const selected = option.value === language;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              lang={option.value}
              onClick={() => setLanguage(option.value)}
              className={`flex h-12 items-center justify-center gap-2 rounded-full border text-[15px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
                selected ? "border-accent bg-accent-muted text-accent" : "border-border bg-surface-raised text-text-secondary active:bg-surface-overlay"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

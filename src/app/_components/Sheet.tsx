"use client";

import { useEffect, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { useBackToClose } from "./navigation";
import { XIcon } from "./ui";

/**
 * A panel that rises from the bottom edge on a phone and sits centered on a
 * wide screen. Back, Escape, the scrim and the close button all dismiss it.
 */
export function Sheet({
  open,
  onClose,
  labelledBy,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  useBackToClose(open, onClose);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <button type="button" aria-label={t("common.closeDialog")} className="sheet-scrim absolute inset-0 cursor-default bg-black/70" onClick={onClose} />
      <div
        className="sheet-panel relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-[var(--radius-xl)] border border-border-strong bg-surface shadow-[0_-12px_40px_rgba(0,0,0,0.45)] sm:rounded-[var(--radius-xl)]"
        style={{ paddingBottom: "var(--safe-bottom)" }}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border-strong sm:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-3">
          <div className="min-w-0">
            <h2 id={labelledBy} className="text-xl font-bold leading-tight text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{title}</h2>
            {subtitle && <p className="mt-1 text-[13px] text-text-tertiary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-raised text-text-secondary outline-none active:bg-surface-overlay focus-visible:ring-2 focus-visible:ring-accent"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}

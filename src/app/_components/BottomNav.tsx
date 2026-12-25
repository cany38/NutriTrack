"use client";

import type { ReactNode } from "react";
import { useI18n, type MessageKey } from "@/lib/i18n";
import type { Screen } from "./navigation";

type TabScreen = Exclude<Screen, "settings">;

const ICONS: Record<Exclude<TabScreen, "add">, ReactNode> = {
  today: <path d="M4 10.5L12 4l8 6.5V19a1 1 0 01-1 1h-4.5v-5.5h-5V20H5a1 1 0 01-1-1v-8.5z" />,
  progress: <path d="M4 19.5h16M6.5 15.5l3.5-4 3 2.5 5-6.5M15 7.5h3v3" />,
  checkin: <><path d="M8 4.5h8a2 2 0 012 2V19a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 016 19V6.5a2 2 0 012-2z" /><path d="M9.5 4.5V6h5V4.5M9 12.5l2 2 4-4.5" /></>,
  plan: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="3.5" /><path d="M12 4.5V2.5M19.5 12h2" /></>,
};

const LABELS: Record<TabScreen, MessageKey> = {
  today: "nav.today",
  progress: "nav.progress",
  add: "nav.add",
  checkin: "nav.checkin",
  plan: "nav.plan",
};

function NavIcon({ screen }: { screen: Exclude<TabScreen, "add"> }) {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[screen]}
    </svg>
  );
}

/**
 * The phone's main navigation: four destinations and the one primary action in
 * the middle, all inside thumb reach and above the system gesture bar.
 */
export function BottomNav({ screen, onNavigate }: { screen: Screen; onNavigate: (next: TabScreen) => void }) {
  const { t } = useI18n();
  const order: TabScreen[] = ["today", "progress", "add", "checkin", "plan"];

  return (
    <nav
      aria-label={t("nav.label")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-[#0a1119]/95 backdrop-blur-md"
      style={{ paddingBottom: "var(--safe-bottom)" }}
    >
      <ul className="mx-auto grid h-[var(--bottom-nav-height)] max-w-lg grid-cols-5 px-1">
        {order.map((item) => {
          const active = screen === item;
          if (item === "add") {
            return (
              <li key={item} className="flex items-start justify-center">
                <button
                  type="button"
                  onClick={() => onNavigate(item)}
                  aria-current={active ? "page" : undefined}
                  className="group -mt-5 flex flex-col items-center gap-1 outline-none"
                >
                  <span
                    className={`flex h-14 w-14 items-center justify-center rounded-full border-4 border-bg text-[#071019] shadow-[0_6px_16px_rgba(0,0,0,0.45)] transition-transform duration-150 group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-accent group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-bg ${active ? "bg-accent-hover" : "bg-accent"}`}
                  >
                    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                  <span className={`text-xs font-semibold leading-none ${active ? "text-accent" : "text-text-secondary"}`}>{t(LABELS[item])}</span>
                </button>
              </li>
            );
          }
          return (
            <li key={item} className="flex">
              <button
                type="button"
                onClick={() => onNavigate(item)}
                aria-current={active ? "page" : undefined}
                className={`relative flex flex-1 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${active ? "text-accent" : "text-text-tertiary active:text-text-primary"}`}
              >
                <span className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${active ? "bg-accent-muted" : ""}`}>
                  <NavIcon screen={item} />
                </span>
                <span className={`text-xs leading-none ${active ? "font-semibold" : "font-medium"}`}>{t(LABELS[item])}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

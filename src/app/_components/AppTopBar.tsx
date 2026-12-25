"use client";

import type { Profile } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { ProfileAvatarImage } from "./ProfileAvatar";
import { GearIcon } from "./ui";

/**
 * Screen context at the top: who is tracking, which screen this is, and the way
 * into settings. Tapping the profile returns to the profile picker.
 */
export function AppTopBar({
  profile,
  title,
  targetKcal,
  onSwitchProfile,
  onOpenSettings,
}: {
  profile: Profile;
  title: string;
  targetKcal: number;
  onSwitchProfile: () => void;
  onOpenSettings: () => void;
}) {
  const { t, number } = useI18n();

  return (
    <header
      className="sticky top-0 z-30 border-b border-border/70 bg-bg/92 backdrop-blur-md"
      style={{ paddingTop: "var(--safe-top)" }}
    >
      <div className="mx-auto flex h-16 max-w-lg items-center gap-3 px-4">
        <button
          type="button"
          onClick={onSwitchProfile}
          aria-label={t("top.switchProfile", { name: profile.name })}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-md)] py-1.5 pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-gradient-to-br from-accent to-accent-hover text-sm font-bold text-[#071019]">
            <ProfileAvatarImage
              profile={profile}
              size={40}
              className="h-10 w-10 object-cover"
              fallback={<span>{profile.name.charAt(0).toUpperCase()}</span>}
            />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-lg font-bold leading-tight text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              {title}
            </span>
            <span className="block truncate text-[13px] leading-tight text-text-tertiary">
              {t("top.profileLine", { name: profile.name, kcal: number(Math.round(targetKcal)) })}
              {profile.isSample && (
                <span className="ml-1.5 rounded-full bg-accent-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                  {t("gate.sample.badge")}
                </span>
              )}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label={t("top.settings")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary outline-none transition-colors active:bg-surface-overlay focus-visible:ring-2 focus-visible:ring-accent"
        >
          <GearIcon className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

"use client";

import { useState } from "react";
import type { Profile } from "@/lib/storage";
import { saveMeasurements, upsertProfile, useMeasurements } from "@/lib/storage";
import { buildUpdatedProfile } from "@/lib/profile-settings";
import { useI18n } from "@/lib/i18n";
import { ArrowLeftIcon, Button, Input } from "./ui";
import { ManagedAvatarPicker } from "./ProfileAvatar";
import { NotificationSettings } from "./NotificationSettings";
import { BackupPanel } from "./BackupPanel";
import { SyncPanel } from "./SyncPanel";
import { LanguageSetting } from "./LanguageSetting";

function numberValue(value: number | undefined): string {
  return typeof value === "number" ? String(value) : "";
}

function parseOptional(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="px-1 text-[13px] font-semibold text-text-tertiary">{title}</h2>
      {children}
    </section>
  );
}

export function ProfileSettings({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const { t, message } = useI18n();
  const measurements = useMeasurements(profile.id);
  const [name, setName] = useState(profile.name);
  const [weightKg, setWeightKg] = useState(numberValue(profile.metrics.weightKg));
  const [ageYears, setAgeYears] = useState(numberValue(profile.metrics.ageYears));
  const [bodyFatPercent, setBodyFatPercent] = useState(numberValue(profile.metrics.bodyFatPercent));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const result = buildUpdatedProfile(profile, {
      name,
      weightKg: Number(weightKg.replace(",", ".")),
      heightCm: profile.metrics.heightCm,
      ageYears: Number(ageYears.replace(",", ".")),
      bodyFatPercent: parseOptional(bodyFatPercent),
      sex: profile.metrics.sex,
      activityLevel: profile.metrics.activityLevel,
      goal: profile.goal ?? "maintain",
      dietAggressiveness: profile.dietAggressiveness,
      targetWeightKg: profile.targetWeightKg,
      targetBodyFatPercent: profile.targetBodyFatPercent,
      targetCalories: profile.targetCalories,
    });
    if (!result.ok) {
      setError(message(result.error));
      return;
    }
    try {
      const weightChanged = result.profile.metrics.weightKg !== profile.metrics.weightKg;
      const bodyFatChanged = result.profile.metrics.bodyFatPercent !== profile.metrics.bodyFatPercent;
      if (weightChanged || bodyFatChanged) {
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const measurement = {
          profileId: profile.id,
          date: today,
          weightKg: result.profile.metrics.weightKg,
          bodyFatPercent: result.profile.metrics.bodyFatPercent,
        };
        saveMeasurements(profile.id, [...measurements.filter((item) => item.date !== today), measurement].sort((a, b) => a.date.localeCompare(b.date)));
      }
      upsertProfile(result.profile);
      setError(null);
      setSaved(true);
    } catch {
      setError(t("settings.saveError"));
    }
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/92 backdrop-blur-md" style={{ paddingTop: "var(--safe-top)" }}>
        <div className="mx-auto flex h-16 max-w-lg items-center gap-2 px-2">
          <button
            type="button"
            onClick={onClose}
            aria-label={t("settings.back")}
            className="flex h-12 w-12 items-center justify-center rounded-full text-text-secondary outline-none active:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeftIcon className="h-6 w-6" />
          </button>
          <h1 className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("screen.settings")}</h1>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-8 px-4 pb-16 pt-5" style={{ paddingBottom: "calc(var(--safe-bottom) + 4rem)" }}>
        <SettingsGroup title={t("settings.group.app")}>
          <LanguageSetting />
        </SettingsGroup>

        <SettingsGroup title={t("settings.group.profile")}>
          <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
            <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("settings.photo")}</h3>
            <p className="mt-1 text-[13px] text-text-tertiary">{t("settings.photoHint")}</p>
            <div className="mt-4">
              <ManagedAvatarPicker profile={profile} />
            </div>
          </div>

          <form onSubmit={submit} className="space-y-4 rounded-[var(--radius-xl)] border border-border bg-surface p-5">
            <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("settings.identity")}</h3>
            <Input label={t("settings.name")} name="name" value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} autoComplete="off" />
            <div className="grid grid-cols-2 gap-3">
              <Input label={t("settings.weight")} name="weightKg" value={weightKg} onChange={(e) => { setWeightKg(e.target.value); setSaved(false); }} inputMode="decimal" suffix="kg" />
              <Input label={t("settings.age")} name="ageYears" value={ageYears} onChange={(e) => { setAgeYears(e.target.value); setSaved(false); }} inputMode="numeric" suffix={t("settings.ageUnit")} />
            </div>
            <Input
              label={t("settings.bodyFat")}
              name="bodyFatPercent"
              value={bodyFatPercent}
              onChange={(e) => { setBodyFatPercent(e.target.value); setSaved(false); }}
              inputMode="decimal"
              suffix="%"
              placeholder={t("settings.optional")}
              hint={t("settings.bodyFatHint")}
            />

            <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-lg)] bg-surface-raised p-4">
              <div>
                <dt className="text-xs text-text-tertiary">{t("settings.height")}</dt>
                <dd className="mt-0.5 font-mono text-base font-semibold text-text-primary">
                  {profile.metrics.heightCm > 0 ? `${numberValue(profile.metrics.heightCm)} cm` : t("settings.notSet")}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-tertiary">{t("settings.sex")}</dt>
                <dd className="mt-0.5 text-base font-semibold text-text-primary">{profile.metrics.sex === "female" ? t("settings.female") : t("settings.male")}</dd>
              </div>
              <p className="col-span-2 text-xs leading-snug text-text-tertiary">{t("settings.lockedHint")}</p>
            </dl>

            {error && <p role="alert" className="rounded-[var(--radius-md)] bg-danger/10 p-3 text-sm text-danger">{error}</p>}
            {saved && <p role="status" className="rounded-[var(--radius-md)] bg-success/10 p-3 text-sm text-success">{t("settings.saved")}</p>}

            <Button type="submit" size="lg" className="w-full">{t("settings.saveProfile")}</Button>
            <p className="text-center text-xs text-text-tertiary">{t("settings.goalsHint")}</p>
          </form>
        </SettingsGroup>

        <SettingsGroup title={t("settings.group.notifications")}>
          <NotificationSettings />
        </SettingsGroup>

        <SettingsGroup title={t("settings.group.data")}>
          <BackupPanel />
          <SyncPanel />
        </SettingsGroup>
      </main>
    </div>
  );
}

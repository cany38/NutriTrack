"use client";

import { useState } from "react";
import type { Profile } from "@/lib/storage";
import { saveMeasurements, upsertProfile, useMeasurements } from "@/lib/storage";
import { buildUpdatedProfile } from "@/lib/profile-settings";
import { ArrowLeftIcon, Button, Card, CardHeader, CameraIcon, GearIcon, LockIcon, Input } from "./ui";
import { ManagedAvatarPicker } from "./ProfileAvatar";
import { NotificationSettings } from "./NotificationSettings";
import { BackupPanel } from "./BackupPanel";
import { SyncPanel } from "./SyncPanel";

function numberValue(value: number | undefined): string {
  return typeof value === "number" ? String(value) : "";
}

function parseOptional(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function ProfileSettings({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const measurements = useMeasurements(profile.id);
  const [name, setName] = useState(profile.name);
  const [weightKg, setWeightKg] = useState(numberValue(profile.metrics.weightKg));
  const [ageYears, setAgeYears] = useState(numberValue(profile.metrics.ageYears));
  const [bodyFatPercent, setBodyFatPercent] = useState(numberValue(profile.metrics.bodyFatPercent));
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      setError(result.error);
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
      onClose();
    } catch {
      setError("Could not save these settings locally.");
    }
  }

  return (
    <main className="relative mx-auto max-w-3xl px-4 py-8 sm:px-6">
      {/* ambient */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-28 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-accent opacity-[0.05] blur-[110px]" />
      </div>

      {/* Header */}
      <div className="fade-up mb-6 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/12 text-accent shadow-sm">
            <GearIcon className="h-5 w-5" />
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-text-tertiary">Profile controls</p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-text-primary" style={{ fontFamily: "var(--font-display)", letterSpacing: "-0.02em" }}>
              Settings
            </h1>
            <p className="mt-1 max-w-md text-sm leading-relaxed text-text-secondary">Update your identity and photo. Goals and targets are managed in Plan. Changes stay on this device.</p>
          </div>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={onClose} className="shrink-0">
          <ArrowLeftIcon className="h-3.5 w-3.5" />
          Dashboard
        </Button>
      </div>

      <form onSubmit={submit} className="space-y-5">
        {/* Photo */}
        <div className="fade-up overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface shadow-md" style={{ animationDelay: "60ms" }}>
          <div className="grid sm:grid-cols-[200px_1fr]">
            <div className="relative overflow-hidden bg-gradient-to-br from-accent/20 via-accent/8 to-surface p-6 flex flex-col justify-between min-h-[180px]">
              <div className="absolute -right-10 -bottom-10 h-36 w-36 rounded-full border-[18px] border-white/[0.06]" />
              <div className="relative">
                <div className="flex items-center gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">01</p>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface border border-border text-accent">
                    <CameraIcon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
                  Profile photo
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Square crop. Drag to position, zoom below, WhatsApp style.</p>
              </div>
              <div className="relative mt-6 hidden items-center gap-2 rounded-full border border-accent/15 bg-surface/70 px-3 py-2 text-[11px] text-text-secondary backdrop-blur sm:flex w-fit">
                <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
                Local only
              </div>
            </div>
            <div className="p-5 sm:p-6 flex flex-col justify-center">
              <ManagedAvatarPicker profile={profile} />
            </div>
          </div>
        </div>

        {/* Identity */}
        <Card className="fade-up overflow-hidden" style={{ animationDelay: "110ms" }}>
          <CardHeader
            title="Your identity"
            description="Name, weight and age. Saved locally."
            icon={<span className="text-sm">◈</span>}
          />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Input label="Name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. John" />
            <Input label="Current weight" name="weightKg" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} inputMode="decimal" suffix="kg" />
            <Input label="Age" name="ageYears" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} inputMode="numeric" suffix="y" />
            <Input label="Body fat" name="bodyFatPercent" value={bodyFatPercent} onChange={(e) => setBodyFatPercent(e.target.value)} inputMode="decimal" suffix="%" placeholder="Optional" hint="Enables Katch-McArdle BMR" />
          </div>
        </Card>

        {/* Locked */}
        <Card className="fade-up overflow-hidden" style={{ animationDelay: "160ms" }}>
          <CardHeader title="Locked measurements" description="Height and biological sex are fixed after creation." icon={<LockIcon className="h-4 w-4" />} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">Height</p>
              <p className="mt-1 font-mono text-sm font-semibold text-text-primary">{profile.metrics.heightCm > 0 ? (
                <>{numberValue(profile.metrics.heightCm)} <span className="font-sans text-xs font-normal text-text-tertiary">cm</span></>
              ) : "Not set"}</p>
              <p className="mt-1 text-[11px] text-text-tertiary">Cannot be changed in settings.</p>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">Biological sex</p>
              <p className="mt-1 text-sm font-semibold text-text-primary">{profile.metrics.sex === "female" ? "Female" : "Male"}</p>
              <p className="mt-1 text-[11px] text-text-tertiary">Used with Mifflin-St Jeor.</p>
            </div>
          </div>
        </Card>

        <NotificationSettings />

        <BackupPanel />

        <SyncPanel />

        {error && (
          <div role="alert" className="fade-up rounded-[var(--radius-sm)] border border-danger/20 bg-danger-bg p-3.5 text-xs font-medium text-danger" style={{ animationDelay: "260ms" }}>
            {error}
          </div>
        )}

        <div className="fade-up flex justify-end gap-2 pt-2" style={{ animationDelay: "300ms" }}>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="md" className="min-w-[140px]">
            Save settings
          </Button>
        </div>
      </form>
    </main>
  );
}

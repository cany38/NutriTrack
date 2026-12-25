"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityLevel,
  Goal,
  Profile,
} from "@/lib/storage";
import type { Aggressiveness } from "@/lib/tracking";
import {
  createId,
  deleteProfile,
  listMeasurements,
  saveMeasurements,
  setActiveProfileId,
  upsertProfile,
  useProfiles,
} from "@/lib/storage";
import { sanitizeDecimalInput } from "@/lib/format";
import { avatarRepository } from "@/lib/db";
import { loadSampleProfiles } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import {
  ArrowLeftIcon,
  Button,
  ConfirmDialog,
  Input,
  PencilIcon,
  PlusIcon,
  Select,
  TrashIcon,
  UserIcon,
} from "./ui";
import { ControlledAvatarPicker, ProfileAvatarImage } from "./ProfileAvatar";
import { RestorePrompt } from "./RestorePrompt";
import { LanguageSetting } from "./LanguageSetting";

const GOAL_OPTIONS: Array<{
  id: Goal;
  labelKey: "plan.goal.lose" | "plan.goal.maintain" | "plan.goal.gain";
  descKey: "plan.goal.lose.desc" | "plan.goal.maintain.desc" | "plan.goal.gain.desc";
  color: string;
}> = [
  { id: "lose", labelKey: "plan.goal.lose", descKey: "plan.goal.lose.desc", color: "#b58e9a" },
  { id: "maintain", labelKey: "plan.goal.maintain", descKey: "plan.goal.maintain.desc", color: "#6fa8dc" },
  { id: "gain", labelKey: "plan.goal.gain", descKey: "plan.goal.gain.desc", color: "#76c893" },
];

const PACE_OPTIONS: Array<{
  id: Aggressiveness;
  labelKey: "gate.form.pace.light" | "gate.form.pace.moderate" | "gate.form.pace.aggressive" | "gate.form.pace.extreme";
  descKey: "gate.form.pace.lightDesc" | "gate.form.pace.moderateDesc" | "gate.form.pace.aggressiveDesc" | "gate.form.pace.extremeDesc";
  dots: number;
}> = [
  { id: "light", labelKey: "gate.form.pace.light", descKey: "gate.form.pace.lightDesc", dots: 1 },
  { id: "moderate", labelKey: "gate.form.pace.moderate", descKey: "gate.form.pace.moderateDesc", dots: 2 },
  { id: "aggressive", labelKey: "gate.form.pace.aggressive", descKey: "gate.form.pace.aggressiveDesc", dots: 3 },
  { id: "extreme", labelKey: "gate.form.pace.extreme", descKey: "gate.form.pace.extremeDesc", dots: 4 },
];

const ACTIVITY_KEYS: ActivityLevel[] = ["sedentary", "light", "moderate", "active", "veryActive"];

function parseDecimal(val: string): number {
  const n = parseFloat(sanitizeDecimalInput(val));
  return isNaN(n) ? 0 : Math.round(n * 10) / 10;
}

function formatNum(val: number | undefined): string {
  if (typeof val !== "number" || isNaN(val)) return "0";
  return (Math.round(val * 10) / 10).toString();
}

function computeSuggested(weightStr: string, bfStr: string, tbfStr: string): number | null {
  const tbfRaw = tbfStr.trim().replace(/[^0-9]/g, "");
  const tbf = tbfRaw ? parseInt(tbfRaw, 10) : NaN;
  if (isNaN(tbf) || tbf < 5 || tbf > 30) return null;
  const w = parseDecimal(weightStr);
  const bfRaw = bfStr.trim();
  const bf = bfRaw ? parseDecimal(bfStr) : NaN;
  if (!w || isNaN(bf) || bf <= 0 || bf > 70) return null;
  const currentLean = w * (1 - bf / 100);
  const targetLeanFraction = 1 - tbf / 100;
  const idealWeightNoLoss = currentLean / targetLeanFraction;
  const totalLossNoLoss = w - idealWeightNoLoss;
  if (totalLossNoLoss <= 0) return Math.round(idealWeightNoLoss * 10) / 10;
  const estimatedFatLoss = totalLossNoLoss / (1 - 0.20 * targetLeanFraction);
  const estimatedLoss = estimatedFatLoss / (1 - 0.20);
  const suggested = w - estimatedLoss;
  if (!Number.isFinite(suggested) || suggested <= 0) return null;
  return Math.round(suggested * 10) / 10;
}

export function ProfileGate() {
  const { t } = useI18n();
  const profiles = useProfiles();
  const [isCreating, setIsCreating] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [deletingProfile, setDeletingProfile] = useState<Profile | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const isEmpty = profiles.length === 0;

  function startSamples() {
    setSampleError(null);
    try {
      loadSampleProfiles();
    } catch {
      setSampleError(t("gate.sample.failed"));
    }
  }

  function closeForm() {
    setIsCreating(false);
    setEditing(null);
  }

  function confirmDeleteProfile() {
    if (!deletingProfile) return;
    deleteProfile(deletingProfile.id);
    setDeletingProfile(null);
  }

  // Create or edit profile page
  if (isCreating) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-2xl rounded-[var(--radius-xl)] border border-border bg-surface overflow-hidden shadow-lg">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border bg-surface-raised px-6 py-4">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.jpg" alt="" className="h-7 w-7 rounded-lg object-cover border border-border" />
              <div>
                <h2 className="text-base font-semibold text-text-primary leading-none" style={{ fontFamily: "var(--font-display)" }}>
                  {editing ? t("gate.form.editTitle") : t("gate.form.createTitle")}
                </h2>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={closeForm}>
              {isEmpty && <ArrowLeftIcon className="h-3.5 w-3.5 mr-1" />}
              {isEmpty ? t("common.back") : t("common.cancel")}
            </Button>
          </div>
          {/* Form */}
          <div className="p-6">
            <CreateProfileForm initial={editing} onCreated={closeForm} />
          </div>
        </div>
      </div>
    );
  }

  // Welcome page (no profiles yet)
  if (isEmpty) {
    return (
      <div className="relative flex min-h-screen flex-col overflow-hidden bg-bg px-4 py-4 sm:px-8 sm:py-8">
        {/* Top bar with language switcher */}
        <div className="relative z-20 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.jpg"
              alt="NutriTrack"
              className="h-8 w-8 rounded-xl object-cover border border-border"
            />
            <span className="font-bold text-text-primary text-base" style={{ fontFamily: "var(--font-display)" }}>
              NutriTrack
            </span>
          </div>
          <LanguageSetting compact />
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center py-4 text-center">
          {/* Hero headline (compact so CTA is visible above fold) */}
          <div className="fade-up mb-3">
            <h1
              className="text-2xl sm:text-3xl font-bold tracking-tight text-text-primary leading-tight"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {t("gate.welcome.title")}
            </h1>
            <p className="mt-2 text-xs sm:text-[13px] text-text-secondary leading-relaxed">
              {t("gate.welcome.desc")}
            </p>
          </div>

          {/* Feature pills */}
          <div className="fade-up flex flex-wrap items-center justify-center gap-2 mb-4">
            <div className="flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1 text-xs text-text-secondary">
              <svg className="h-3.5 w-3.5 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
              </svg>
              <span className="font-medium text-text-primary">{t("gate.feature.vision")}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1 text-xs text-text-secondary">
              <svg className="h-3.5 w-3.5 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
              </svg>
              <span className="font-medium text-text-primary">{t("gate.feature.local")}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1 text-xs text-text-secondary">
              <svg className="h-3.5 w-3.5 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
              <span className="font-medium text-text-primary">{t("gate.feature.tdee")}</span>
            </div>
          </div>

          {/* CTA card */}
          <div
            className="fade-up w-full rounded-[var(--radius-xl)] border border-border bg-surface p-5 text-center shadow-lg"
          >
            <p className="text-xs text-text-tertiary mb-0.5">{t("gate.welcome.ready")}</p>
            <p className="text-base font-semibold text-text-primary mb-4" style={{ fontFamily: "var(--font-display)" }}>
              {t("gate.welcome.createPrompt")}
            </p>
            <Button onClick={() => setIsCreating(true)} size="lg" className="w-full justify-center">
              <PlusIcon className="h-4 w-4 mr-2" />
              {t("gate.welcome.start")}
            </Button>
            <Button onClick={startSamples} size="md" variant="secondary" className="mt-2.5 w-full justify-center">
              {t("gate.welcome.sample")}
            </Button>
            <p className="mt-2 text-xs text-text-tertiary">
              {t("gate.welcome.sampleHint")}
            </p>
            {sampleError && (
              <p role="alert" className="mt-2 text-xs font-medium text-danger">
                {sampleError}
              </p>
            )}
            <p className="mt-3 text-xs text-text-tertiary">
              {t("gate.welcome.privacy")}
            </p>
            <RestorePrompt />
          </div>
        </div>
      </div>
    );
  }

  // Profile Selection page
  return (
    <div className="relative flex min-h-screen items-center justify-center p-4 sm:p-8">
      <div className="relative z-10 w-full max-w-md fade-up">
        {/* Brand header above card with Language switcher */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpg" alt="" className="h-8 w-8 rounded-xl object-cover border border-border" />
            <span className="font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              NutriTrack
            </span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSetting compact />
            <Button size="sm" variant="subtle" onClick={() => setIsCreating(true)}>
              <PlusIcon className="h-3.5 w-3.5 mr-1" />
              {t("gate.select.new")}
            </Button>
          </div>
        </div>

        {/* Profile list card */}
        <div className="rounded-[var(--radius-xl)] border border-border bg-surface overflow-hidden shadow-lg">
          <div className="border-b border-border px-5 py-3.5 bg-surface-raised">
            <h2 className="text-sm font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              {t("gate.select.title")}
            </h2>
            <p className="text-xs text-text-tertiary mt-0.5">{t("gate.select.desc")}</p>
          </div>

          <ul role="list" className="p-2 space-y-1">
            {profiles.map((p) => {
              const initial = p.name.charAt(0).toUpperCase();
              const goalObj = GOAL_OPTIONS.find((g) => g.id === p.goal);
              return (
                <li key={p.id}>
                  <div className="group flex items-center justify-between gap-3 rounded-[var(--radius-lg)] p-3 transition-colors hover:bg-surface-raised">
                    <button
                      type="button"
                      onClick={() => setActiveProfileId(p.id)}
                      className="flex flex-1 items-center gap-3.5 text-left cursor-pointer min-w-0"
                    >
                      {/* Avatar */}
                      <div className="relative h-11 w-11 shrink-0">
                        <ProfileAvatarImage
                          profile={p}
                          size={44}
                          className="rounded-xl overflow-hidden border border-border"
                          fallback={
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface-overlay text-text-primary font-bold text-base border border-border">
                              {initial || <UserIcon className="h-4 w-4" />}
                            </div>
                          }
                        />
                        {goalObj && (
                          <span
                            className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-surface"
                            style={{ backgroundColor: goalObj.color }}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-text-primary group-hover:text-accent transition-colors" style={{ fontFamily: "var(--font-display)" }}>
                            {p.name}
                          </span>
                          {goalObj && (
                            <span
                              className="rounded-full px-2 py-0.5 text-xs font-semibold border"
                              style={{
                                color: goalObj.color,
                                borderColor: `${goalObj.color}30`,
                                backgroundColor: `${goalObj.color}12`,
                              }}
                            >
                              {t(goalObj.labelKey)}
                            </span>
                          )}
                          {p.isSample && (
                            <span className="rounded-full border border-accent/30 bg-accent-muted px-2 py-0.5 text-xs font-semibold text-accent">
                              {t("gate.sample.badge")}
                            </span>
                          )}
                        </div>
                        <span className="block text-xs font-mono tabular-nums text-text-tertiary mt-0.5">
                          {formatNum(p.metrics.weightKg)} kg · {formatNum(p.metrics.heightCm)} cm · {formatNum(p.metrics.ageYears)} y{typeof p.metrics.bodyFatPercent === "number" ? ` · ${formatNum(p.metrics.bodyFatPercent)}% bf` : ""}
                        </span>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 opacity-90 sm:opacity-0 transition-opacity group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(p);
                          setIsCreating(true);
                        }}
                        aria-label={t("gate.select.editAria", { name: p.name })}
                        className="text-text-tertiary hover:text-accent"
                      >
                        <PencilIcon className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingProfile(p);
                        }}
                        aria-label={t("gate.select.deleteAria", { name: p.name })}
                        className="text-text-tertiary hover:text-danger"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <ConfirmDialog
        open={deletingProfile !== null}
        title={t("gate.delete.title")}
        description={deletingProfile ? t("gate.delete.desc", { name: deletingProfile.name }) : ""}
        confirmLabel={t("gate.delete.confirm")}
        confirmVariant="danger"
        onConfirm={confirmDeleteProfile}
        onCancel={() => setDeletingProfile(null)}
      />
    </div>
  );
}

// ======================================
// CREATE / EDIT PROFILE FORM
// ======================================
function CreateProfileForm({
  onCreated,
  initial,
}: {
  onCreated: (profile: Profile) => void;
  initial?: Profile | null;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial?.name ?? "");
  const [weightKg, setWeightKg] = useState(initial?.metrics.weightKg?.toString() ?? "");
  const [heightCm, setHeightCm] = useState(initial?.metrics.heightCm?.toString() ?? "");
  const [ageYears, setAgeYears] = useState(initial?.metrics.ageYears?.toString() ?? "");
  const [bodyFatPercent, setBodyFatPercent] = useState(initial?.metrics.bodyFatPercent?.toString() ?? "");
  const [sex, setSex] = useState<"male" | "female">(initial?.metrics.sex ?? "male");
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(initial?.metrics.activityLevel ?? "moderate");
  const [goal, setGoal] = useState<Goal>(initial?.goal ?? "lose");
  const [aggressiveness, setAggressiveness] = useState<Aggressiveness>(initial?.dietAggressiveness ?? "moderate");
  const [targetWeightKg, setTargetWeightKg] = useState(initial?.targetWeightKg?.toString() ?? "");
  const [targetBodyFatPercent, setTargetBodyFatPercent] = useState(initial?.targetBodyFatPercent?.toString() ?? "");
  const [avatarBlob, setAvatarBlob] = useState<Blob | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestedWeight = useMemo(
    () => computeSuggested(weightKg, bodyFatPercent, targetBodyFatPercent),
    [weightKg, bodyFatPercent, targetBodyFatPercent]
  );

  const prevSuggestedRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (avatarPreview && avatarPreview.startsWith("blob:")) {
        try { URL.revokeObjectURL(avatarPreview); } catch {}
      }
    };
  }, [avatarPreview]);

  function applySuggestedWeight(nextSuggested: number | null, nextTargetWeight: string) {
    if (nextSuggested === null) return;
    if (nextTargetWeight.trim() === "") {
      setTargetWeightKg(String(nextSuggested));
      prevSuggestedRef.current = nextSuggested;
      return;
    }
    const parsed = parseDecimal(nextTargetWeight);
    if (prevSuggestedRef.current !== null && Math.abs(parsed - prevSuggestedRef.current) < 0.15) {
      if (Math.abs(parsed - nextSuggested) >= 0.15) {
        setTargetWeightKg(String(nextSuggested));
        prevSuggestedRef.current = nextSuggested;
      }
    }
  }

  function handleNum(setter: (v: string) => void, raw: string) {
    setter(sanitizeDecimalInput(raw));
  }

  function handleWeightChange(raw: string) {
    const next = sanitizeDecimalInput(raw);
    setWeightKg(next);
    applySuggestedWeight(computeSuggested(next, bodyFatPercent, targetBodyFatPercent), targetWeightKg);
  }

  function handleBodyFatChange(raw: string) {
    const next = sanitizeDecimalInput(raw);
    setBodyFatPercent(next);
    applySuggestedWeight(computeSuggested(weightKg, next, targetBodyFatPercent), targetWeightKg);
  }

  function handleTargetBodyFatChange(raw: string) {
    const cleaned = raw.replace(/[^0-9]/g, "");
    let next = "";
    if (cleaned !== "") {
      let num = parseInt(cleaned, 10);
      if (!Number.isNaN(num)) {
        if (num > 30) num = 30;
        next = String(num);
      }
    }
    setTargetBodyFatPercent(next);
    applySuggestedWeight(computeSuggested(weightKg, bodyFatPercent, next), targetWeightKg);
  }

  function handleAvatarChange(blob: Blob | null, preview: string | null) {
    setAvatarBlob(blob);
    setAvatarPreview(preview);
    setRemoveAvatar(blob === null && preview === null && Boolean(initial?.avatarImageId));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName) { setError(t("gate.error.name")); return; }
    const w = parseDecimal(weightKg);
    const h = parseDecimal(heightCm);
    const a = parseDecimal(ageYears);
    const hasBodyFat = bodyFatPercent.trim() !== "";
    const bf = parseDecimal(bodyFatPercent);
    const targetWeight = parseDecimal(targetWeightKg);
    if (w <= 0 || h <= 0 || a <= 0) { setError(t("gate.error.positiveNumbers")); return; }
    if (hasBodyFat && (bf <= 0 || bf > 70)) { setError(t("gate.error.bodyFatRange")); return; }
    if (targetWeightKg.trim() && targetWeight <= 0) { setError(t("gate.error.targetWeightPositive")); return; }
    if (targetBodyFatPercent.trim()) {
      const tbfInt = parseInt(targetBodyFatPercent.replace(/[^0-9]/g, ""), 10);
      if (isNaN(tbfInt) || tbfInt < 5 || tbfInt > 30) {
        setError(t("gate.error.targetBfRange"));
        return;
      }
    }

    const profileId = initial?.id ?? createId();
    const baseProfile: Profile = {
      ...initial,
      id: profileId,
      name: trimmedName,
      createdAt: initial?.createdAt ?? new Date().toISOString(),
      metrics: { weightKg: w, heightCm: h, ageYears: a, bodyFatPercent: hasBodyFat ? bf : undefined, sex, activityLevel },
      goal,
      dietAggressiveness: aggressiveness,
      targetWeightKg: targetWeightKg.trim() ? targetWeight : undefined,
      targetBodyFatPercent: targetBodyFatPercent.trim() ? parseInt(targetBodyFatPercent, 10) : undefined,
    };
    if (avatarBlob) {
      baseProfile.avatarImageId = profileId;
    } else if (removeAvatar) {
      delete (baseProfile as unknown as Record<string, unknown>).avatarImageId;
    } else if (initial?.avatarImageId) {
      baseProfile.avatarImageId = initial.avatarImageId;
    }
    try {
      upsertProfile(baseProfile);
      if (avatarBlob) {
        await avatarRepository.put(profileId, avatarBlob);
      } else if (removeAvatar && initial?.avatarImageId) {
        await avatarRepository.delete(profileId).catch(() => undefined);
      }
      const measurementChanged = !initial || initial.metrics.weightKg !== baseProfile.metrics.weightKg || initial.metrics.bodyFatPercent !== baseProfile.metrics.bodyFatPercent;
      if (measurementChanged) {
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const measurement = { profileId: baseProfile.id, date: today, weightKg: w, bodyFatPercent: hasBodyFat ? bf : undefined };
        const currentMeasurements = listMeasurements(baseProfile.id);
        saveMeasurements(baseProfile.id, [...currentMeasurements.filter((item) => item.date !== today), measurement].sort((a, b) => a.date.localeCompare(b.date)));
      }
      if (!initial) setActiveProfileId(baseProfile.id);
      onCreated(baseProfile);
    } catch {
      setError(t("gate.error.saveFailed"));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {/* Step 1: Identity */}
      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
          {t("gate.form.identityTitle")}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-text-tertiary">
          {t("gate.form.identityDesc")}
        </p>

        <div className="mt-4">
          <Input
            label={t("gate.form.nameLabel")}
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("gate.form.namePlaceholder")}
            autoFocus
          />
          <p className="mt-1.5 text-xs text-text-tertiary">{t("gate.form.nameHint")}</p>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <p className="text-xs font-semibold text-text-primary mb-3">
            {t("gate.form.photoLabel")} <span className="font-normal text-text-tertiary">{t("gate.form.optional")}</span>
          </p>
          <ControlledAvatarPicker
            profile={initial ?? (name.trim() ? { id: "preview", name: name.trim(), avatarImageId: undefined } as Profile : null)}
            pendingBlob={avatarBlob}
            pendingPreview={avatarPreview}
            onChange={handleAvatarChange}
          />
        </div>
      </div>

      {/* Step 2: Goal & Pace */}
      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
            {t("gate.form.goalTitle")}
          </h3>
          <p className="mt-1 text-xs text-text-tertiary">{t("gate.form.dietPaceHint")}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {GOAL_OPTIONS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGoal(g.id)}
              className={`flex flex-col items-start gap-1 rounded-[var(--radius-lg)] border-2 p-3.5 text-left transition-all cursor-pointer ${
                goal === g.id ? "shadow-md" : "hover:border-border-strong"
              }`}
              style={
                goal === g.id
                  ? {
                      backgroundColor: g.color,
                      borderColor: g.color,
                    }
                  : {
                      borderColor: "var(--border)",
                      backgroundColor: "var(--surface-raised)",
                    }
              }
            >
              <span className={`text-sm font-bold ${goal === g.id ? "text-white" : "text-text-primary"}`} style={{ fontFamily: "var(--font-display)" }}>
                {t(g.labelKey)}
              </span>
              <span className={`text-xs ${goal === g.id ? "text-white/90" : "text-text-tertiary"}`}>
                {t(g.descKey)}
              </span>
            </button>
          ))}
        </div>

        {/* Diet pace */}
        <div>
          <p className="text-xs font-medium text-text-secondary mb-2">{t("gate.form.dietPace")}</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label={t("gate.form.dietPace")}>
            {PACE_OPTIONS.map(({ id, labelKey, descKey, dots }) => {
              const isActive = aggressiveness === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  onClick={() => setAggressiveness(id)}
                  className={`rounded-[var(--radius-lg)] border-2 p-3 text-left transition-all ${
                    isActive
                      ? "shadow-md text-white " +
                        (id === "extreme"
                          ? "border-[#7f1d1d] bg-[#7f1d1d]"
                          : id === "aggressive"
                          ? "border-danger bg-danger"
                          : id === "moderate"
                          ? "border-warning bg-warning"
                          : "border-success bg-success")
                      : "border-border bg-surface-raised hover:border-border-strong"
                  }`}
                >
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4].map((i) => (
                      <span
                        key={i}
                        className={`h-1.5 w-3.5 rounded-full ${
                          i <= dots
                            ? isActive
                              ? "bg-white"
                              : id === "light"
                              ? "bg-success"
                              : id === "moderate"
                              ? "bg-warning"
                              : id === "aggressive"
                              ? "bg-danger"
                              : "bg-[#7f1d1d]"
                            : "bg-surface-overlay"
                        }`}
                      />
                    ))}
                  </div>
                  <span className={`mt-2 block text-xs font-bold ${isActive ? "text-white" : "text-text-primary"}`}>
                    {t(labelKey)}
                  </span>
                  <span className={`mt-0.5 block text-xs leading-relaxed ${isActive ? "text-white/90" : "text-text-tertiary"}`}>
                    {t(descKey)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Step 3: Baseline Measurements */}
      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
            {t("gate.form.baselineTitle")}
          </h3>
          <p className="mt-1 text-xs text-text-tertiary">
            {t("gate.form.baselineDesc")}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            label={t("gate.form.weightLabel")}
            name="weightKg"
            type="text"
            inputMode="decimal"
            value={weightKg}
            onChange={(e) => handleWeightChange(e.target.value)}
            placeholder="76.5"
            suffix="kg"
          />
          <Input
            label={t("gate.form.heightLabel")}
            name="heightCm"
            type="text"
            inputMode="decimal"
            value={heightCm}
            onChange={(e) => handleNum(setHeightCm, e.target.value)}
            placeholder="175"
            suffix="cm"
          />
          <Input
            label={t("gate.form.ageLabel")}
            name="ageYears"
            type="text"
            inputMode="decimal"
            value={ageYears}
            onChange={(e) => handleNum(setAgeYears, e.target.value)}
            placeholder="28"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-border">
          <Input
            label={t("gate.form.bodyFatLabel")}
            name="bodyFatPercent"
            type="text"
            inputMode="decimal"
            value={bodyFatPercent}
            onChange={(e) => handleBodyFatChange(e.target.value)}
            placeholder="15.5"
            suffix="%"
            hint={t("gate.form.bodyFatHint")}
          />
          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              {t("gate.form.sexLabel")}
            </label>
            <div className="grid h-11 grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSex("male")}
                className={`cursor-pointer rounded-full border text-xs font-semibold transition-colors ${
                  sex === "male"
                    ? "border-accent bg-accent text-[#071019]"
                    : "border-border bg-surface-raised text-text-secondary hover:text-text-primary"
                }`}
              >
                {t("gate.form.sexMale")}
              </button>
              <button
                type="button"
                onClick={() => setSex("female")}
                className={`cursor-pointer rounded-full border text-xs font-semibold transition-colors ${
                  sex === "female"
                    ? "border-accent bg-accent text-[#071019]"
                    : "border-border bg-surface-raised text-text-secondary hover:text-text-primary"
                }`}
              >
                {t("gate.form.sexFemale")}
              </button>
            </div>
            <p className="mt-1 text-xs text-text-tertiary">{t("gate.form.sexHint")}</p>
          </div>
        </div>

        <div className="pt-2 border-t border-border">
          <Select
            label={t("gate.form.activityLabel")}
            name="activityLevel"
            value={activityLevel}
            onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
            hint={t("gate.form.activityHint")}
          >
            {ACTIVITY_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`level.${k}.long`)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Step 4: Destination */}
      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
            {t("gate.form.destTitle")}
          </h3>
          <p className="mt-1 text-xs text-text-tertiary">
            {t("gate.form.destDesc")}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label={t("gate.form.targetBfLabel")}
            name="targetBodyFatPercent"
            type="text"
            inputMode="numeric"
            value={targetBodyFatPercent}
            onChange={(e) => handleTargetBodyFatChange(e.target.value)}
            placeholder="15"
            suffix="%"
            hint={t("gate.form.targetBfHint")}
          />
          <Input
            label={t("gate.form.targetWeightLabel")}
            name="targetWeightKg"
            type="text"
            inputMode="decimal"
            value={targetWeightKg}
            onChange={(e) => handleNum(setTargetWeightKg, e.target.value)}
            placeholder="72.0"
            suffix="kg"
            hint={t("gate.form.targetWeightHint")}
          />
        </div>

        {suggestedWeight !== null ? (
          <div className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-accent/20 bg-accent-muted/40 p-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-[#071019]">
              <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v18m9-9H3" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">{t("gate.form.suggestedTitle")}</p>
              <p className="text-xs text-text-secondary">{t("gate.form.suggestedDesc")}</p>
            </div>
            <strong className="whitespace-nowrap font-mono text-base font-bold tabular-nums text-accent" style={{ fontFamily: "var(--font-display)" }}>
              {suggestedWeight} kg
            </strong>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-dashed border-border-strong p-3.5">
            <p className="text-xs leading-relaxed text-text-tertiary">
              {t("gate.form.suggestedEmpty")}
            </p>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-[var(--radius-lg)] bg-danger-bg border border-danger/20 p-3.5 text-xs font-medium text-danger">
          {error}
        </div>
      )}

      <Button type="submit" size="lg" className="w-full justify-center">
        {initial ? t("gate.form.submitEdit") : t("gate.form.submitCreate")}
      </Button>
    </form>
  );
}

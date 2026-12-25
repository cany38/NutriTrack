"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityLevel,
  Goal,
  Profile,
} from "@/lib/storage";
import type { Aggressiveness } from "@/lib/tracking";
import {
  ACTIVITY_LABELS,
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

const GOALS: { id: Goal; label: string; sub: string; color: string }[] = [
  { id: "lose",     label: "Weight Loss",    sub: "Calculated deficit",  color: "#b58e9a" },
  { id: "maintain", label: "Maintenance",    sub: "Balanced intake", color: "#6fa8dc" },
  { id: "gain",     label: "Muscle Gain",    sub: "Calculated surplus",  color: "#76c893" },
];

const FEATURES = [
  { icon: "◎", label: "AI Vision",     detail: "Gemini identifies every ingredient in your photo" },
  { icon: "⬡", label: "Local by default",  detail: "Profiles and meal history stay in this browser; photos are sent to Gemini only for analysis" },
  { icon: "⟳", label: "Auto TDEE",    detail: "Body metrics and activity estimate your daily energy needs" },
];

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
      setSampleError("Could not load the sample profiles on this device.");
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
          <div className="flex items-center justify-between border-b border-border bg-surface-raised/50 px-8 py-5">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.jpg" alt="" className="h-7 w-7 rounded-lg object-cover border border-border" />
              <div>
                <p className="text-[11px] uppercase tracking-widest text-text-tertiary font-mono mb-0.5">NutriTrack</p>
                <h2 className="text-base font-semibold text-text-primary leading-none" style={{ fontFamily: "var(--font-display)" }}>
                  {editing ? "Edit Profile" : "Create Profile"}
                </h2>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={closeForm}>
              {isEmpty && <ArrowLeftIcon className="h-3.5 w-3.5" />}
              {isEmpty ? "Back" : "Cancel"}
            </Button>
          </div>
          {/* Form */}
          <div className="p-8">
            <CreateProfileForm initial={editing} onCreated={closeForm} />
          </div>
        </div>
      </div>
    );
  }

  // Welcome page (no profiles yet)
  if (isEmpty) {
    return (
      <div className="relative flex min-h-screen overflow-hidden bg-bg">
        {/* ambient glow behind hero */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 h-[500px] w-[700px] rounded-full bg-accent opacity-[0.06] blur-[120px]" />
        </div>

        <div className="relative z-10 flex w-full flex-col items-center justify-center px-4 py-16 sm:px-8">
          {/* Logo badge */}
          <div className="fade-up mb-10 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.jpg"
              alt="NutriTrack"
              className="h-14 w-14 rounded-2xl object-cover border border-border shadow-md glow-pulse"
            />
            <div>
              <p className="text-[11px] uppercase tracking-widest text-text-tertiary font-mono">Nutrition Intelligence</p>
              <p className="text-lg font-bold text-text-primary leading-tight" style={{ fontFamily: "Space Grotesk, sans-serif" }}>NutriTrack</p>
            </div>
          </div>

          {/* Hero headline */}
          <div className="fade-up text-center max-w-xl mb-5" style={{ animationDelay: "60ms" }}>
            <h1
              className="text-4xl sm:text-5xl font-bold tracking-tight text-text-primary leading-[1.1]"
              style={{ fontFamily: "Space Grotesk, sans-serif", letterSpacing: "-0.03em" }}
            >
              Track food with
              <br />
              <span className="text-accent">AI precision.</span>
            </h1>
            <p className="mt-4 text-base text-text-secondary leading-relaxed">
              Snap a photo. Gemini Vision identifies ingredients and estimates calories and macros. Profiles stay local, while selected food photos are sent to Gemini for analysis.
            </p>
          </div>

          {/* Feature pills */}
          <div className="fade-up flex flex-wrap items-center justify-center gap-2 mb-10" style={{ animationDelay: "120ms" }}>
            {FEATURES.map((f) => (
              <div
                key={f.label}
                className="group flex items-center gap-2.5 rounded-full border border-border bg-surface-raised px-4 py-2 text-xs text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
              >
                <span className="text-accent text-sm">{f.icon}</span>
                <span className="font-medium">{f.label}</span>
                <span className="hidden group-hover:inline text-text-tertiary"> {f.detail}</span>
              </div>
            ))}
          </div>

          {/* CTA card */}
          <div
            className="fade-up w-full max-w-sm rounded-[var(--radius-xl)] border border-border bg-surface p-8 text-center shadow-lg"
            style={{ animationDelay: "180ms" }}
          >
            <p className="text-sm text-text-tertiary mb-1">Ready to begin?</p>
            <p className="text-base font-semibold text-text-primary mb-6" style={{ fontFamily: "Space Grotesk, sans-serif" }}>
              Create your metabolic profile
            </p>
            <Button onClick={() => setIsCreating(true)} size="lg" className="w-full">
              <PlusIcon className="h-4 w-4 mr-2" />
              Get Started
            </Button>
            <Button onClick={startSamples} size="md" variant="secondary" className="mt-3 w-full">
              Try a sample profile
            </Button>
            <p className="mt-2 text-[11px] leading-relaxed text-text-tertiary">
              Loads three example profiles with invented data. Delete them whenever you like.
            </p>
            {sampleError && (
              <p role="alert" className="mt-2 text-xs font-medium text-danger">
                {sampleError}
              </p>
            )}
            <p className="mt-4 text-[11px] text-text-tertiary">
              No account needed · Data stays on this device
            </p>
            <RestorePrompt />
          </div>

          {/* Macro decoration row */}
          <div className="fade-up mt-10 flex items-center gap-6" style={{ animationDelay: "240ms" }}>
            {[
              { label: "Protein", color: "#38bdf8", value: "32g" },
              { label: "Carbs",   color: "#f59e0b", value: "54g" },
              { label: "Fat",     color: "#fb7185", value: "18g" },
            ].map((m) => (
              <div key={m.label} className="flex items-center gap-2 text-xs text-text-tertiary">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: m.color }} />
                <span className="font-mono font-bold" style={{ color: m.color }}>{m.value}</span>
                <span>{m.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Profile Selection page
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4 sm:p-8">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 h-[400px] w-[600px] rounded-full bg-accent opacity-[0.05] blur-[100px]" />
      </div>

      <div className="relative z-10 w-full max-w-md fade-up">
        {/* Brand header above card */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpg" alt="" className="h-8 w-8 rounded-xl object-cover border border-border" />
            <span className="font-semibold text-text-primary" style={{ fontFamily: "Space Grotesk, sans-serif" }}>
              NutriTrack
            </span>
          </div>
          <Button size="sm" variant="subtle" onClick={() => setIsCreating(true)}>
            <PlusIcon className="h-3.5 w-3.5 mr-1" />
            New Profile
          </Button>
        </div>

        {/* Profile list card */}
        <div className="rounded-[var(--radius-xl)] border border-border bg-surface overflow-hidden shadow-lg">
          <div className="border-b border-border px-6 py-4 bg-surface-raised/40">
            <h2 className="text-sm font-semibold text-text-primary" style={{ fontFamily: "Space Grotesk, sans-serif" }}>
              Who&apos;s tracking today?
            </h2>
            <p className="text-xs text-text-tertiary mt-0.5">Select a profile to continue</p>
          </div>

          <ul role="list" className="p-2 space-y-0.5">
            {profiles.map((p) => {
              const initial = p.name.charAt(0).toUpperCase();
              const goalObj = GOALS.find((g) => g.id === p.goal);
              return (
                <li key={p.id}>
                  <div className="group flex items-center justify-between gap-3 rounded-[var(--radius-md)] p-3 transition-colors hover:bg-surface-raised">
                    <button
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
                          <span className="truncate text-sm font-semibold text-text-primary group-hover:text-accent transition-colors" style={{ fontFamily: "Space Grotesk, sans-serif" }}>
                            {p.name}
                          </span>
                          {goalObj && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border"
                              style={{
                                color: goalObj.color,
                                borderColor: `${goalObj.color}30`,
                                backgroundColor: `${goalObj.color}12`,
                              }}
                            >
                              {goalObj.label}
                            </span>
                          )}
                          {p.isSample && (
                            <span className="rounded-full border border-accent/30 bg-accent-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
                              Sample
                            </span>
                          )}
                        </div>
                        <span className="block text-xs text-text-tertiary mt-0.5" style={{ fontFamily: "Space Mono, monospace" }}>
                          {formatNum(p.metrics.weightKg)}kg · {formatNum(p.metrics.heightCm)}cm · {formatNum(p.metrics.ageYears)}y{typeof p.metrics.bodyFatPercent === "number" ? ` · ${formatNum(p.metrics.bodyFatPercent)}% bf` : ""}
                        </span>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(p);
                          setIsCreating(true);
                        }}
                        aria-label={`Edit profile ${p.name}`}
                        className="text-text-tertiary hover:text-accent"
                      >
                        <PencilIcon className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingProfile(p);
                        }}
                        aria-label={`Delete profile ${p.name}`}
                        className="text-text-tertiary hover:text-danger"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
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
        title="Delete profile"
        description={deletingProfile ? `Delete profile "${deletingProfile.name}" and all records?` : ""}
        confirmLabel="Delete"
        onConfirm={confirmDeleteProfile}
        onCancel={() => setDeletingProfile(null)}
      />
    </div>
  );
}

// ======================================
// CREATE PROFILE FORM
// ======================================
function CreateProfileForm({
  onCreated,
  initial,
}: {
  onCreated: (profile: Profile) => void;
  initial?: Profile | null;
}) {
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
    if (!trimmedName) { setError("Please enter a profile name."); return; }
    const w = parseDecimal(weightKg);
    const h = parseDecimal(heightCm);
    const a = parseDecimal(ageYears);
    const hasBodyFat = bodyFatPercent.trim() !== "";
    const bf = parseDecimal(bodyFatPercent);
    const targetWeight = parseDecimal(targetWeightKg);
    if (w <= 0 || h <= 0 || a <= 0) { setError("Weight, height, and age must be valid positive numbers."); return; }
    if (hasBodyFat && (bf <= 0 || bf > 70)) { setError("Body fat % must be between 1 and 70."); return; }
    if (targetWeightKg.trim() && targetWeight <= 0) { setError("Target weight must be a positive number."); return; }
    if (targetBodyFatPercent.trim()) {
      const tbfInt = parseInt(targetBodyFatPercent.replace(/[^0-9]/g, ""), 10);
      if (isNaN(tbfInt) || tbfInt < 5 || tbfInt > 30) {
        setError("Target body fat % must be an integer between 5 and 30.");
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
      setError("Could not save this profile locally.");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {/* Identity */}
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-accent/30 bg-surface shadow-[0_12px_30px_rgba(0,0,0,0.2)]">
        <div className="grid sm:grid-cols-[180px_1fr]">
          <div className="relative overflow-hidden bg-accent p-5 text-[#071019] sm:p-6">
            <div className="absolute -bottom-10 -right-8 h-32 w-32 rounded-full border-[20px] border-white/15" />
            <p className="relative text-[11px] font-bold uppercase tracking-[0.16em]">Step 1</p>
            <div className="relative mt-10 flex h-16 w-16 items-center justify-center rounded-[20px] bg-[#071019] text-2xl font-bold text-accent shadow-lg overflow-hidden border border-white/10">
              {avatarPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarPreview} alt="" className="h-full w-full object-cover" />
              ) : initial?.avatarImageId && !removeAvatar ? (
                <span className="h-full w-full">
                  <ProfileAvatarImage profile={initial} size={64} className="h-full w-full object-cover" />
                </span>
              ) : (
                name.trim().charAt(0).toUpperCase() || "N"
              )}
            </div>
            <p className="relative mt-4 text-xs font-semibold uppercase tracking-[0.1em] opacity-70">Your identity</p>
          </div>
          <div className="p-5 sm:p-6">
            <h3 className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Set up your profile</h3>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-text-secondary">Give your dashboard a name so your progress feels personal from the first entry.</p>
            <div className="mt-5">
              <Input
                label="Profile name"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. John"
                autoFocus
              />
              <p className="mt-2 text-[11px] text-text-tertiary">Shown on your local profile only.</p>
            </div>
            <div className="mt-6 border-t border-border pt-5">
              <p className="text-xs font-semibold text-text-primary mb-3">Profile photo <span className="font-normal text-text-tertiary">(optional)</span></p>
              <ControlledAvatarPicker
                profile={initial ?? (name.trim() ? { id: "preview", name: name.trim(), avatarImageId: undefined } as Profile : null)}
                pendingBlob={avatarBlob}
                pendingPreview={avatarPreview}
                onChange={handleAvatarChange}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Goal */}
      <div className="rounded-[var(--radius-md)] border border-border bg-surface overflow-hidden">
        <div className="bg-surface-raised/60 px-5 py-3 border-b border-border">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-text-secondary">Step 2</p>
          <p className="mt-0.5 text-xs text-text-tertiary">Choose your direction and pace.</p>
        </div>
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {GOALS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGoal(g.id)}
                className={`group relative flex flex-col items-start gap-1.5 overflow-hidden rounded-[var(--radius-md)] border-2 p-4 text-left transition-all cursor-pointer ${goal === g.id ? "shadow-md" : "hover:border-border-strong"}`}
                style={goal === g.id ? {
                  backgroundColor: g.color,
                  borderColor: g.color,
                } : {
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface-raised)",
                }}
              >
                <span className={`flex h-8 w-8 items-center justify-center rounded-full ${goal === g.id ? "bg-white/20 text-white" : "bg-surface-overlay text-text-tertiary"}`}>
                  {g.id === "lose" ? (
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 5.25l-7.5 7.5-7.5-7.5m15 6l-7.5 7.5-7.5-7.5" /></svg>
                  ) : g.id === "maintain" ? (
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}><path strokeLinecap="round" strokeLinejoin="round" d="M6 12h12" /></svg>
                  ) : (
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 18.75l7.5-7.5 7.5 7.5m-15-6l7.5-7.5 7.5 7.5" /></svg>
                  )}
                </span>
                <span className={`text-sm font-bold ${goal === g.id ? "text-white" : "text-text-primary"}`} style={{ fontFamily: "var(--font-display)" }}>
                  {g.label}
                </span>
                <span className={`text-[11px] ${goal === g.id ? "text-white/80" : "text-text-tertiary"}`}>
                  {g.sub}
                </span>
              </button>
            ))}
          </div>

          {/* Diet pace */}
          <div>
            <p className="text-xs font-medium text-text-secondary mb-2">Diet pace</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Diet pace">
              {([
                ["light", "Light", "Gentle and easy to stick to"],
                ["moderate", "Moderate", "Balanced pace for most people"],
                ["aggressive", "Aggressive", "Fast, needs strong consistency"],
                ["extreme", "Extreme", "Strongest available deficit, requires caution"],
              ] as const).map(([id, label, sub]) => {
                const isActive = aggressiveness === id;
                const dots = id === "light" ? 1 : id === "moderate" ? 2 : id === "aggressive" ? 3 : 4;
                return (
                  <button key={id} type="button" role="radio" aria-checked={isActive} onClick={() => setAggressiveness(id as Aggressiveness)}
                    className={`rounded-[var(--radius-md)] border-2 p-3 text-left transition-all ${isActive ? "shadow-md text-white " + (id === "extreme" ? "border-[#7f1d1d] bg-[#7f1d1d]" : id === "aggressive" ? "border-danger bg-danger" : id === "moderate" ? "border-warning bg-warning" : "border-success bg-success") : "border-border bg-surface-raised hover:border-border-strong"}`}>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4].map((i) => (
                        <span key={i} className={`h-1.5 w-4 rounded-full ${i <= dots ? (isActive ? "bg-white" : id === "light" ? "bg-success" : id === "moderate" ? "bg-warning" : id === "aggressive" ? "bg-danger" : "bg-[#7f1d1d]") : "bg-surface-overlay"}`} />
                      ))}
                    </div>
                    <span className={`mt-2 block text-xs font-bold ${isActive ? "text-white" : "text-text-primary"}`}>{label}</span>
                    <span className={`mt-1 block text-[11px] leading-relaxed ${isActive ? "text-white/80" : "text-text-tertiary"}`}>{sub}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-text-tertiary">A pace estimate, not medical advice.</p>
          </div>
        </div>
      </div>

      {/* Measurements */}
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface">
        <div className="flex items-start justify-between gap-4 border-b border-border bg-surface-raised px-5 py-5 sm:px-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Step 3</p>
            <h3 className="mt-1 text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Map your baseline</h3>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">These numbers power your energy estimate.</p>
          </div>
          <div className="hidden items-center gap-2 rounded-[var(--radius-sm)] border border-success/25 bg-success-bg px-3 py-2 sm:flex">
            <span className="h-2 w-2 rounded-full bg-success" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-success">Private by default</span>
          </div>
        </div>
        <div className="space-y-5 p-5 sm:p-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">Core measurements</p>
              <span className="font-mono text-[10px] text-text-quaternary">01 / 03</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="overflow-hidden rounded-[var(--radius-md)] border border-accent/25 bg-accent-muted/30">
                <div className="h-1 w-full bg-accent" />
                <div className="p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/20 text-accent">
                      <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0012 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 01-2.031.352 5.988 5.988 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971z" /></svg>
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-accent">Weight</span>
                  </div>
                  <Input aria-label="Weight" name="weightKg" type="text" inputMode="decimal" value={weightKg} onChange={(e) => handleWeightChange(e.target.value)} placeholder="76.5" suffix="kg" hint="Max 1 decimal" />
                </div>
              </div>
              <div className="overflow-hidden rounded-[var(--radius-md)] border border-success/25 bg-success-bg/40">
                <div className="h-1 w-full bg-success" />
                <div className="p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-success/20 text-success">
                      <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5L7.5 3m0 0L12 7.5M7.5 3v13.5m13.5 0L16.5 21m0 0L12 16.5m4.5 4.5V7.5" /></svg>
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-success">Height</span>
                  </div>
                  <Input aria-label="Height" name="heightCm" type="text" inputMode="decimal" value={heightCm} onChange={(e) => handleNum(setHeightCm, e.target.value)} placeholder="175.0" suffix="cm" hint="Max 1 decimal" />
                </div>
              </div>
              <div className="overflow-hidden rounded-[var(--radius-md)] border border-warning/25 bg-warning-bg/40">
                <div className="h-1 w-full bg-warning" />
                <div className="p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-warning/20 text-warning">
                      <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-warning">Age</span>
                  </div>
                  <Input aria-label="Age" name="ageYears" type="text" inputMode="decimal" value={ageYears} onChange={(e) => handleNum(setAgeYears, e.target.value)} placeholder="28" suffix="y" hint="Years" />
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">Body profile</p>
              <span className="font-mono text-[10px] text-text-quaternary">02 / 03</span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="overflow-hidden rounded-[var(--radius-md)] border border-danger/25 bg-danger-bg/40">
                <div className="h-1 w-full bg-danger" />
                <div className="p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-danger/20 text-danger">
                      <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.048 8.287 8.287 0 009 9.6a8.983 8.983 0 013.361-6.867 8.21 8.21 0 003 2.48z" /><path strokeLinecap="round" strokeLinejoin="round" d="M12 18a3.75 3.75 0 00.495-7.467 5.99 5.99 0 00-1.925 3.546 5.974 5.974 0 01-2.133-1A3.75 3.75 0 0012 18z" /></svg>
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-danger">Body fat</span>
                  </div>
                  <Input aria-label="Body fat" name="bodyFatPercent" type="text" inputMode="decimal" value={bodyFatPercent} onChange={(e) => handleBodyFatChange(e.target.value)} placeholder="15.5" suffix="%" hint="Optional. Enables Katch-McArdle BMR" />
                </div>
              </div>
              <div className="overflow-hidden rounded-[var(--radius-md)] border border-accent/25 bg-accent-muted/30">
                <div className="h-1 w-full bg-accent" />
                <div className="p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/20 text-accent">
                      <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-accent">Biological sex</span>
                  </div>
                  <div className="grid h-10 grid-cols-2 gap-2">
                    {(["male", "female"] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSex(s)}
                        className={`cursor-pointer rounded-[var(--radius-sm)] border text-xs font-medium capitalize transition-colors ${sex === s ? "border-accent bg-accent text-[#071019]" : "border-border bg-surface-raised text-text-secondary hover:text-text-primary"}`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] text-text-tertiary">Used with the Mifflin-St Jeor formula.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">Movement profile</p>
              <span className="font-mono text-[10px] text-text-quaternary">03 / 03</span>
            </div>
            <div className="overflow-hidden rounded-[var(--radius-md)] border border-success/25 bg-success-bg/40">
              <div className="h-1 w-full bg-success" />
              <div className="p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-success/20 text-success">
                    <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.59 14.37a6 6 0 01-5.84 7.38v-4.8m5.84-2.58a14.98 14.98 0 006.16-12.12A14.98 14.98 0 009.631 8.41m5.96 5.96a14.926 14.926 0 01-5.841 2.58m-.119-8.54a6 6 0 00-7.381 5.84h4.8m2.581-5.84a14.927 14.927 0 00-2.58 5.84m2.699 2.7c-.103.021-.207.041-.311.06a15.09 15.09 0 01-2.448-2.448 14.9 14.9 0 01.06-.312m-2.24 2.39a4.493 4.493 0 00-1.757 4.306 4.493 4.493 0 004.306-1.758M16.5 9a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z" /></svg>
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-success">Activity level</span>
                </div>
                <Select aria-label="Activity level" name="activityLevel" value={activityLevel} onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)} hint="Sets your TDEE multiplier">
                  {(Object.keys(ACTIVITY_LABELS) as ActivityLevel[]).map((k) => (
                    <option key={k} value={k}>{ACTIVITY_LABELS[k]}</option>
                  ))}
                </Select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Targets */}
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-warning/30 bg-surface shadow-[0_12px_30px_rgba(0,0,0,0.18)]">
        <div className="grid sm:grid-cols-[1fr_170px]">
          <div className="border-b border-warning/20 bg-gradient-to-br from-warning/20 via-surface-raised to-surface px-5 py-5 sm:border-b-0 sm:border-r sm:px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Step 4</p>
          <h3 className="mt-1 text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Choose your destination</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Optional targets make your forecast more useful.</p>
          <div className="mt-6 hidden h-1.5 w-full overflow-hidden rounded-full bg-surface-overlay sm:block">
            <div className="h-full w-2/3 rounded-full bg-warning" />
          </div>
          <p className="mt-2 hidden text-[10px] text-text-tertiary sm:block">Your target becomes the reference line for progress.</p>
          </div>
          <div className="flex items-center justify-center bg-surface-raised/50 p-5 sm:p-4">
            <div className="text-center">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-text-tertiary">Target status</p>
              <div className="mx-auto mt-3 flex h-14 w-14 items-center justify-center rounded-full border-4 border-warning/30 text-warning">
                <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v18m9-9H3" /></svg>
              </div>
              <p className="mt-3 text-xs font-semibold text-text-secondary">Not set yet</p>
            </div>
          </div>
        </div>
        <div className="space-y-4 p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Target body fat"
              name="targetBodyFatPercent"
              type="text"
              inputMode="numeric"
              value={targetBodyFatPercent}
              onChange={(e) => handleTargetBodyFatChange(e.target.value)}
              placeholder="Optional"
              suffix="%"
              hint="5 to 30, integer only"
            />
            <Input label="Target weight" name="targetWeightKg" type="text" inputMode="decimal" value={targetWeightKg} onChange={(e) => handleNum(setTargetWeightKg, e.target.value)} placeholder="Optional" suffix="kg" hint="Used for estimated target date" />
          </div>

          {suggestedWeight !== null ? (
            <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-accent/20 bg-accent-muted/50 p-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
                <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v18m9-9H3" /></svg>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-accent">Suggested weight</p>
                <p className="mt-0.5 text-xs text-text-secondary">Based on your current body composition and target.</p>
              </div>
              <strong className="ml-auto whitespace-nowrap text-base font-bold text-accent" style={{ fontFamily: "var(--font-display)" }}>{suggestedWeight} kg</strong>
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-border-strong p-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-raised text-text-tertiary">
                <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l2.5 2.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
              </div>
              <p className="text-xs leading-relaxed text-text-tertiary">Add your weight, body fat, and target body fat to see a recommendation.</p>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[var(--radius-sm)] bg-danger-bg border border-danger/20 p-3 text-xs font-medium text-danger">
          {error}
        </div>
      )}

      <Button type="submit" size="lg" className="w-full">
        {initial ? "Save Changes" : "Save and Start Tracking"}
      </Button>
    </form>
  );
}

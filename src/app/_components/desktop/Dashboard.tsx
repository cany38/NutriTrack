"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dataUrlToBlob } from "@/lib/db";
import type {
  FoodEntry,
  MacroResult,
  Profile,
} from "@/lib/storage";
import {
  bmr,
  createId,
  deleteEntry,
  setActiveProfileId,
  tdee,
  upsertProfile,
  useActivityCheckIns,
  useEntries,
  useMeasurements,
  saveEntries,
  saveEntryWithImage,
  migrateEntries,
} from "@/lib/storage";
import {
  Button,
  CameraIcon,
  Card,
  CardHeader,
  TrashIcon,
  UserIcon,
  GearIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ConfirmDialog,
  CheckIcon,
  XIcon,
} from "./ui";
import { FoodUpload } from "./FoodUpload";
import { MacroTile } from "./MacroTile";
import { LogReminderCard, useLogReminders } from "./LogReminders";
import { useAutoBackup } from "./AutoBackup";
import { useAutoSync } from "./AutoSync";
import { ManualMealForm } from "./ManualMealForm";
import { EntryImage } from "./EntryImage";
import { MeasurementForm, ProgressPanel } from "./TrackingPanel";
import { TrajectoryPanel } from "./TrajectoryPanel";
import {
  calculateOveragePenaltyKcal,
  calculateWeeklyAdherence,
  calculateWeightTrend,
  CALORIE_TOLERANCE_KCAL,
  calorieDayStatus,
  carryoversEqual,
  distributePenalty,
  getAllFoodCarryovers,
  getFoodCarryoverForDay,
  mergeCarryovers,
  PENALTY_FLOOR_KCAL,
  reconcilePenaltyCarryovers,
  shouldOfferCarryover,
  stampEntryBaseTargets,
} from "@/lib/tracking";
import { calculateAdaptivePlan, profileWithLatestMeasurement, TAPER_GRACE_WEEKS } from "@/lib/adaptive";
import { activityCarryoversEqual, activityPlanForLevel, caffeineAllowanceByDay, foodCaffeineMgForDay, getActivityCarryoverForDay, getAllActivityCarryovers, isScheduledWorkoutDay, normalizeActivityCarryovers, sumItemCaffeineMg } from "@/lib/activity";
import { ProfileSettings } from "./ProfileSettings";
import { PlanPanel } from "./PlanPanel";
import { ProfileAvatarImage } from "./ProfileAvatar";
import { MealDetailDialog } from "./MealDetailDialog";
import { GeminiQuotaPanel } from "./GeminiQuotaPanel";
import CoachPanel from "./CoachPanel";
import { formatGrams, formatKcal, roundToSingleDecimal } from "@/lib/format";

type Tab = "progress" | "plan" | "coach" | "measurement" | "food" | "trajectory";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "progress", label: "Progress" },
  { id: "plan", label: "Plan" },
  { id: "coach", label: "Recipes and Workouts" },
  { id: "measurement", label: "Daily Check In" },
  { id: "food", label: "Log Food" },
  { id: "trajectory", label: "Advanced Progress" },
];

function TabIcon({ id }: { id: Tab }) {
  const paths: Record<Tab, ReactNode> = {
    progress: <path strokeLinecap="round" strokeLinejoin="round" d="M4 16.5l4.5-4.5 3 3L20 6.5M16 6.5h4v4" />,
    plan: <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3.75h10.5A2.25 2.25 0 0119.5 6v12a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 18V6a2.25 2.25 0 012.25-2.25zM8 8h8M8 12h8M8 16h5" />,
    coach: <><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 9v6M16.5 9v6M4.5 10.5v3M19.5 10.5v3M7.5 12h9" /><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5l.45 1.55a2.25 2.25 0 001.5 1.5L15.5 8l-1.55.45a2.25 2.25 0 00-1.5 1.5L12 11.5l-.45-1.55a2.25 2.25 0 00-1.5-1.5L8.5 8l1.55-.45a2.25 2.25 0 001.5-1.5L12 4.5z" /></>,
    measurement: <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.75a8.25 8.25 0 108.25 8.25A8.25 8.25 0 0012 3.75zm0 4.5v7.5m-3.75-3.75h7.5" />,
    food: <><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 3.75v6a2.25 2.25 0 002.25 2.25V20.25M4.5 3.75v4.5a3 3 0 006 0v-4.5M17.25 3.75c1.5 0 2.25 1.5 2.25 3.75v5.25h-4.5V7.5c0-2.25.75-3.75 2.25-3.75zM17.25 12.75v7.5" /></>,
    trajectory: <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 18.75h16.5M5.25 16.5l3.5-4 3 2.5 5.5-7 2 1.5" />,
  };
  return <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">{paths[id]}</svg>;
}

interface Props {
  profile: Profile;
}

export function nextUploadSession(session: number) {
  return session + 1;
}

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** The local calendar day, kept current across midnight while the app stays open. */
function useTodayISO(): string {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timeout = window.setTimeout(() => setToday(todayISO()), nextMidnight.getTime() - now.getTime() + 1000);
    // Timers stall while a laptop sleeps, so a returning tab checks the date itself.
    const onVisible = () => {
      if (document.visibilityState === "visible") setToday(todayISO());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [today]);
  return today;
}

function sum(entries: FoodEntry[], field: keyof FoodEntry): number {
  return entries.reduce((acc, e) => acc + (e[field] as number), 0);
}

export function Dashboard({ profile }: Props) {
  const entries = useEntries(profile.id);
  const measurements = useMeasurements(profile.id);
  const activityCheckIns = useActivityCheckIns(profile.id);
  const [tab, setTab] = useState<Tab>("progress");
  const today = useTodayISO();
  const [day, setDay] = useState<string>(today);
  const [lastSeenToday, setLastSeenToday] = useState(today);
  if (lastSeenToday !== today) {
    // Someone watching today keeps watching today after midnight; a browsed day stays put.
    setLastSeenToday(today);
    if (day === lastSeenToday) setDay(today);
  }
  const [pendingItems, setPendingItems] = useState<MacroResult[] | null>(null);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [pendingModel, setPendingModel] = useState<string | undefined>(undefined);
  const [pendingNotes, setPendingNotes] = useState<string | undefined>(undefined);
  const [mealName, setMealName] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [uploadSession, setUploadSession] = useState(0);
  const [deletingEntry, setDeletingEntry] = useState<FoodEntry | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<FoodEntry | null>(null);
  useEffect(() => { void migrateEntries(profile.id); }, [profile.id]);
  useAutoBackup();
  useAutoSync();
  const logReminders = useLogReminders({ profile, entries, measurements, activityCheckIns, day });
  const effectiveProfile = useMemo(() => profileWithLatestMeasurement(profile, measurements), [profile, measurements]);

  const dayEntries = useMemo(
    () => entries.filter((e) => e.day === day),
    [entries, day],
  );

  const totals = useMemo(
    () => ({
      calories: sum(dayEntries, "totalCalories"),
      protein: sum(dayEntries, "totalProteinG"),
      carbs: sum(dayEntries, "totalCarbsG"),
      fat: sum(dayEntries, "totalFatG"),
    }),
    [dayEntries],
  );

  const plan = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const e of entries) grouped.set(e.day, (grouped.get(e.day) ?? 0) + e.totalCalories);
    return calculateAdaptivePlan({
      profile: effectiveProfile,
      formulaTdee: tdee(effectiveProfile),
      measurements,
      dailyIntakes: [...grouped.entries()].map(([day, calories]) => ({ day, calories })),
      goal: profile.goal ?? "maintain",
      aggressiveness: profile.dietAggressiveness ?? "moderate",
      activeDietBreak: profile.dietBreak,
      today,
    });
  }, [profile, effectiveProfile, measurements, entries, today]);

  /**
   * The plan as it stands on the day being viewed. The target moves week to week
   * now, so reading today's number under a different day's heading would be wrong
   * in both directions: it understates a future day and overstates a past one.
   *
   * Past days are rebuilt from the data that existed then. Future days keep the
   * whole history and simply run the phase clock forward, which is what makes
   * paging ahead show the target that day will actually carry.
   */
  const dayPlan = useMemo(() => {
    if (day === today) return plan;
    const dayMeasurements = day < today ? measurements.filter((m) => m.date <= day) : measurements;
    const dayProfile = profileWithLatestMeasurement(profile, dayMeasurements);
    const grouped = new Map<string, number>();
    for (const e of entries) {
      if (e.day <= day) grouped.set(e.day, (grouped.get(e.day) ?? 0) + e.totalCalories);
    }
    return calculateAdaptivePlan({
      profile: dayProfile,
      formulaTdee: tdee(dayProfile),
      measurements: dayMeasurements,
      dailyIntakes: [...grouped.entries()].map(([entryDay, calories]) => ({ day: entryDay, calories })),
      goal: profile.goal ?? "maintain",
      aggressiveness: profile.dietAggressiveness ?? "moderate",
      activeDietBreak: profile.dietBreak,
      today: day,
      // Whichever comes first is the last point real data can speak for.
      asOf: day < today ? day : today,
    });
  }, [day, today, plan, profile, measurements, entries]);

  const baseTarget = profile.targetCalories ?? dayPlan.targetCalories;
  /**
   * Penalty carryovers are written to the profile, and they are always scored
   * against today's target. Paging to another day must never rewrite them.
   */
  const baseTargetToday = profile.targetCalories ?? plan.targetCalories;
  const taper = dayPlan.deficitTaper;
  const showTaper =
    profile.targetCalories === undefined &&
    (profile.goal ?? "maintain") === "lose" &&
    !dayPlan.onDietBreak &&
    taper.weeksInDeficit > 0;
  const allFoodCarryovers = useMemo(() => getAllFoodCarryovers(profile), [profile]);
  const allActivityCarryovers = useMemo(() => getAllActivityCarryovers(profile), [profile]);
  const foodCarryover = useMemo(() => getFoodCarryoverForDay(profile, day), [profile, day]);
  const activityCarryover = useMemo(() => getActivityCarryoverForDay(profile, day), [profile, day]);
  const futureActivityPenalties = useMemo(
    () => mergeCarryovers([], allActivityCarryovers.filter((item) => item.forDay > day && item.adjustmentKcal < 0)),
    [allActivityCarryovers, day],
  );
  const dayFoodCaffeineMg = useMemo(() => foodCaffeineMgForDay(entries, day), [entries, day]);
  // Caffeine raises resting burn, and that burn is handed back as intake room. The map
  // covers every day so the penalty engine below scores past days against the same target.
  const caffeineAllowances = useMemo(
    () => caffeineAllowanceByDay({ checkIns: activityCheckIns, entries, bmrKcal: bmr(profile) }),
    [activityCheckIns, entries, profile],
  );
  const caffeineAllowanceKcal = caffeineAllowances.get(day) ?? 0;
  const activityStepCarryover = profile.activityStepCarryover?.forDay === day ? profile.activityStepCarryover.adjustmentSteps : 0;
  // The combined food and activity adjustment never lowers the daily target below 500 kcal.
  const carryoverFloor = PENALTY_FLOOR_KCAL;
  // Caffeine is added after the floor so a heavily penalised day still gets its full bonus.
  const target = Math.max(carryoverFloor, baseTarget + foodCarryover + activityCarryover) + caffeineAllowanceKcal;
  const remainingCalories = Math.max(0, Math.floor(target - totals.calories));
  const appliedActivityCarryover = activityCarryover;
  const isActivityCapped = false;

  useEffect(() => {
    const stamped = stampEntryBaseTargets(entries, today, baseTargetToday);
    if (!stamped) return;
    try {
      saveEntries(profile.id, stamped);
    } catch {
      // Without the snapshot a finished day falls back to the live target, as before.
    }
  }, [entries, today, baseTargetToday, profile.id]);

  useEffect(() => {
    const nextFoodCarryovers = reconcilePenaltyCarryovers({
      entries: entries.map((e) => ({ day: e.day, totalCalories: e.totalCalories, baseTargetKcal: e.baseTargetKcal })),
      today,
      baseTargetKcal: baseTargetToday,
      existingFoodCarryovers: allFoodCarryovers,
      existingActivityCarryovers: allActivityCarryovers,
      goal: profile.goal ?? "maintain",
      floor: PENALTY_FLOOR_KCAL,
      caffeineAllowanceByDay: caffeineAllowances,
    });
    const nextActivityCarryovers = normalizeActivityCarryovers({
      carryovers: allActivityCarryovers,
      foodCarryovers: nextFoodCarryovers,
      today,
      baseTarget: baseTargetToday,
      floor: PENALTY_FLOOR_KCAL,
    });
    const usesLegacyCarryover = profile.calorieCarryover !== undefined || profile.activityCarryover !== undefined;
    if (!usesLegacyCarryover && carryoversEqual(allFoodCarryovers, nextFoodCarryovers) && activityCarryoversEqual(allActivityCarryovers, nextActivityCarryovers)) return;
    upsertProfile({
      ...profile,
      calorieCarryovers: nextFoodCarryovers.length > 0 ? nextFoodCarryovers : undefined,
      calorieCarryover: undefined,
      activityCarryovers: nextActivityCarryovers.length > 0 ? nextActivityCarryovers : undefined,
      activityCarryover: undefined,
    });
  }, [entries, today, profile, baseTargetToday, allFoodCarryovers, allActivityCarryovers, caffeineAllowances]);

  const adherence = useMemo(() => {
    const end = Date.parse(`${day}T00:00:00.000Z`);
    const days = Array.from({ length: 7 }, (_, index) => {
      const iso = new Date(end - (6 - index) * 86400000).toISOString().slice(0, 10);
      const dayEntries = entries.filter((entry) => entry.day === iso);
      const calories = dayEntries.reduce((sum, entry) => sum + entry.totalCalories, 0);
      return { day: iso, consumedCalories: dayEntries.length > 0 ? calories : null };
    });
    return calculateWeeklyAdherence(days, baseTarget, profile.goal ?? "maintain");
  }, [day, entries, profile.goal, baseTarget]);

  const targetMacros = useMemo(() => {
    const baseProteinG = profile.targetCalories
      ? Math.round(effectiveProfile.metrics.weightKg * 2)
      : dayPlan.targetMacros.proteinG;
    const baseFatG = profile.targetCalories
      ? Math.round(effectiveProfile.metrics.weightKg * 0.8)
      : dayPlan.targetMacros.fatG;
    // Base carbs fill whatever the unpenalized base target leaves after
    // protein and fat. Previously only carbs absorbed the penalty, which
    // zeroed them on heavy penalty days (eg base 1822 kcal with P180 F51
    // leaves 161 g carbs, but penalized 512 kcal leaves 0 g with a 0% badge).
    const baseRemainingCals = baseTarget - (baseProteinG * 4 + baseFatG * 9);
    const baseCarbsG = Math.max(0, Math.round(baseRemainingCals / 4));
    // Penalty or bonus scales all macros together so the tiles stay
    // consistent with the calorie target.
    const scale = baseTarget > 0 ? target / baseTarget : 1;
    return {
      proteinG: Math.max(0, Math.round(baseProteinG * scale)),
      carbsG: Math.max(0, Math.round(baseCarbsG * scale)),
      fatG: Math.max(0, Math.round(baseFatG * scale)),
    };
  }, [profile, effectiveProfile, target, baseTarget, dayPlan]);

  const pendingTotals = useMemo(() => {
    if (!pendingItems) return null;
    return {
      calories: Math.round(pendingItems.reduce((a, i) => a + i.calories, 0)),
      proteinG: roundToSingleDecimal(pendingItems.reduce((a, i) => a + i.proteinG, 0)),
      carbsG: roundToSingleDecimal(pendingItems.reduce((a, i) => a + i.carbsG, 0)),
      fatG: roundToSingleDecimal(pendingItems.reduce((a, i) => a + i.fatG, 0)),
      caffeineMg: sumItemCaffeineMg(pendingItems),
    };
  }, [pendingItems]);

  function handleAnalyzed(items: MacroResult[], imageUrl: string, modelUsed?: string, notes?: string) {
    setPendingItems(items);
    setPendingImage(imageUrl);
    setPendingModel(modelUsed);
    setPendingNotes(notes);
    setMealName(items[0]?.name ?? "Meal");
  }

  async function commitEntry() {
    if (!pendingItems || !pendingTotals) return;
    const id = createId();
    const entry: FoodEntry = {
      id,
      profileId: profile.id,
      createdAt: new Date().toISOString(),
      day,
      mealName: mealName.trim() || "Meal",
      notes: pendingNotes,
      imageId: pendingImage ? id : undefined,
      items: pendingItems,
      totalCalories: pendingTotals.calories,
      totalProteinG: pendingTotals.proteinG,
      totalCarbsG: pendingTotals.carbsG,
      totalFatG: pendingTotals.fatG,
      totalCaffeineMg: pendingTotals.caffeineMg > 0 ? Math.round(pendingTotals.caffeineMg) : undefined,
      baseTargetKcal: Math.round(baseTarget),
      modelUsed: pendingModel,
    };
    setSaveError(null);
    try { await saveEntryWithImage(entry, pendingImage ? dataUrlToBlob(pendingImage) : null); cancelPending(); }
    catch { setSaveError("Could not save this meal locally. Please try again."); }
  }

  function cancelPending() {
    setPendingItems(null);
    setPendingImage(null);
    setPendingModel(undefined);
    setPendingNotes(undefined);
    setMealName("");
    setUploadSession(nextUploadSession);
  }

  function remove(id: string) {
    deleteEntry(profile.id, id);
  }

  function confirmRemoveEntry() {
    if (!deletingEntry) return;
    remove(deletingEntry.id);
    setDeletingEntry(null);
  }

  function signOut() {
    setActiveProfileId(null);
  }

  function shiftDay(delta: number) {
    const [y, m, d] = day.split("-").map(Number);
    if (!y || !m || !d) return;
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + delta);
    const ny = date.getFullYear();
    const nm = String(date.getMonth() + 1).padStart(2, "0");
    const nd = String(date.getDate()).padStart(2, "0");
    setDay(`${ny}-${nm}-${nd}`);
  }

  const isToday = day === today;
  const isFutureDay = day > today;
  const caloriePercentRaw = target > 0 ? Math.round((totals.calories / target) * 100) : 0;
  const caloriePercent = Math.min(caloriePercentRaw, 100);
  // Being over the target is not the same as being penalised: the tolerance band
  // absorbs a small miss, so the alarm styling and the alert follow the penalty.
  const { differenceKcal: calDifference, isOver, isPenalized, isWithinTolerance } =
    calorieDayStatus(totals.calories, target);
  const calorieRainbow =
    "linear-gradient(90deg, var(--danger) 0%, #e0a04d 33%, #e8d44d 66%, var(--success) 100%)";

  const goalProgress = useMemo(() => {
    if (profile.targetWeightKg === undefined || measurements.length === 0) return null;
    const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
    const startWeight = sorted[0].weightKg;
    const currentWeight = sorted[sorted.length - 1].weightKg;
    const targetWeight = profile.targetWeightKg;
    const total = targetWeight - startWeight;
    if (total === 0) return 100;
    const done = currentWeight - startWeight;
    const pct = Math.round((done / total) * 100);
    return Math.max(0, Math.min(100, pct));
  }, [profile.targetWeightKg, measurements]);

  const remainingDays = useMemo(() => {
    if (profile.targetWeightKg === undefined || measurements.length === 0) return null;
    const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
    const currentWeight = sorted[sorted.length - 1].weightKg;
    const distance = currentWeight - profile.targetWeightKg;
    if (Math.abs(distance) < 0.05) return 0;
    const trend = calculateWeightTrend(measurements);
    const ratePerWeek =
      trend !== null && Math.sign(trend) === -Math.sign(distance)
        ? Math.abs(trend)
        : plan.plannedWeeklyRateKg;
    if (ratePerWeek <= 0) return null;
    return Math.max(1, Math.ceil(Math.abs(distance) / ratePerWeek) * 7);
  }, [profile.targetWeightKg, measurements, plan.plannedWeeklyRateKg]);
  const selectedActivityPlan = useMemo(
    () => activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan),
    [profile.metrics.activityLevel, profile.activityPlan],
  );
  const selectedDayIsWorkoutDay = useMemo(
    () => isScheduledWorkoutDay(day, selectedActivityPlan),
    [day, selectedActivityPlan],
  );
  const dailyStepGoal = useMemo(
    () => Math.max(0, selectedActivityPlan.stepGoal + activityStepCarryover),
    [selectedActivityPlan.stepGoal, activityStepCarryover],
  );

  const tomorrowISO = (() => {
    const [y, m, d] = day.split("-").map(Number);
    const date = new Date(y, (m ?? 1) - 1, d ?? 1);
    date.setDate(date.getDate() + 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  })();
  const diff = totals.calories - target;
  const canCarryOver = shouldOfferCarryover({
    isToday,
    loggedMealCount: dayEntries.length,
    consumedKcal: totals.calories,
    targetKcal: target,
    existingTomorrowCarryoverKcal: getFoodCarryoverForDay(profile, tomorrowISO),
    dismissedForDay: profile.carryoverDismissedDay === day,
  });

  function applyCarryover() {
    const existingAll = getAllFoodCarryovers(profile);
    const newItem = { forDay: tomorrowISO, adjustmentKcal: -diff };
    const merged = [...existingAll, newItem].sort((a, b) => a.forDay.localeCompare(b.forDay));
    upsertProfile({
      ...profile,
      calorieCarryovers: merged,
      calorieCarryover: undefined,
      carryoverDismissedDay: undefined,
    });
  }

  function dismissCarryover() {
    upsertProfile({ ...profile, carryoverDismissedDay: day });
  }

  function handleReminderAction(kind: "food" | "weighIn" | "activity") {
    setTab(kind === "food" ? "food" : "measurement");
    // The tab content renders below the fold, so without scrolling the click
    // looks like nothing happened. Wait a tick for the tab to mount, then
    // bring the relevant form into view.
    requestAnimationFrame(() => {
      window.setTimeout(() => {
        const targetTestId =
          kind === "food"
            ? "food-log-section"
            : kind === "activity"
              ? "activity-balance-section"
              : "measurement-section";
        const target =
          document.querySelector(`[data-testid="${targetTestId}"]`) ??
          document.getElementById("dashboard-tabs");
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    });
  }

  if (showSettings) {
    return <ProfileSettings profile={profile} onClose={() => setShowSettings(false)} />;
  }

  return (
    <div className="min-h-screen pb-20">
      {/* Top Application Bar */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-bg/82 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.jpg"
              alt="NutriTrack Logo"
              className="h-10 w-10 rounded-[var(--radius-md)] border border-border object-cover shadow-[0_8px_22px_rgba(0,0,0,0.28)]"
            />
            <div>
              <span className="block text-base font-bold leading-tight text-text-primary" style={{ fontFamily: "var(--font-display)", letterSpacing: "-0.02em" }}>NutriTrack</span>
              <span className="hidden text-[10px] font-medium uppercase tracking-[0.14em] text-text-tertiary sm:block">Personal nutrition</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface/80 p-1.5 pr-2.5">
              <div className="h-7 w-7 overflow-hidden rounded-[var(--radius-xs)] border border-border bg-gradient-to-br from-accent to-accent-hover text-xs font-bold text-[#071019] flex items-center justify-center">
                <ProfileAvatarImage
                  profile={profile}
                  size={28}
                  className="h-7 w-7 object-cover"
                  fallback={<span>{profile.name.charAt(0).toUpperCase()}</span>}
                />
              </div>
              <div className="hidden sm:block">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold leading-tight text-text-primary">
                  {profile.name}
                  {profile.isSample && (
                    <span className="rounded-full border border-accent/30 bg-accent-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-accent">Sample</span>
                  )}
                </span>
                <span className="block font-mono text-[9px] leading-tight text-text-tertiary">{target} kcal target</span>
              </div>
            </div>

            <Button variant="ghost" size="sm" onClick={signOut} aria-label="Switch profile">
              <UserIcon className="h-4 w-4 text-text-tertiary" />
              <span className="hidden lg:inline">Switch</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setShowSettings(true)} aria-label="Open settings">
              <GearIcon className="h-4 w-4 text-text-tertiary" />
              <span className="hidden lg:inline">Settings</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-5 sm:px-6 sm:pt-7">
        {/* Date Selector Row */}
        <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[var(--radius-lg)] border border-border bg-gradient-to-r from-surface-raised via-surface to-surface p-4 sm:p-5">
          <div className="pointer-events-none absolute right-0 top-0 h-32 w-32 translate-x-1/3 -translate-y-1/2 rounded-full bg-accent/8" />
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => shiftDay(-1)}
              aria-label="Previous day"
            >
              <ArrowLeftIcon className="h-5 w-5" />
            </Button>
            {isToday ? (
              <span className="rounded-[var(--radius-sm)] bg-accent-muted px-3.5 py-1.5 text-sm font-semibold text-accent">
                Today
              </span>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDay(today)}
              >
                Today
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => shiftDay(1)}
              aria-label="Next day"
            >
              <ArrowRightIcon className="h-5 w-5" />
            </Button>

            <div className="hidden items-center gap-2.5 sm:flex" title={goalProgress === null ? "Set a target weight to track goal progress" : "Progress toward target weight"}>
              <div className="relative h-2 w-32 overflow-hidden rounded-full bg-surface-raised sm:w-44">
                {goalProgress === null ? (
                  <div className="absolute inset-0 bg-surface-overlay" />
                ) : (
                  <>
                    <div className="absolute inset-0" style={{ background: calorieRainbow }} />
                    <div
                      className="absolute inset-y-0 right-0 bg-surface-raised transition-all duration-500"
                      style={{ width: `${100 - goalProgress}%` }}
                    />
                  </>
                )}
              </div>
              <span
                className="font-mono text-sm font-bold bg-clip-text text-transparent"
                style={{ backgroundImage: "linear-gradient(90deg, #e0a04d, #e8d44d, var(--success))" }}
              >
                {goalProgress === null ? "goal" : `${goalProgress}%`}
              </span>
              {remainingDays !== null && (
                <span className="font-mono text-sm font-semibold text-accent">
                  {remainingDays === 0 ? "done" : `${remainingDays}d left`}
                </span>
              )}
            </div>
            {selectedDayIsWorkoutDay && (
              <span
                className="inline-flex shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface py-1.5 pl-2.5 pr-1.5 text-sm font-medium text-text-secondary"
                title={`Workout scheduled, ${selectedActivityPlan.workoutMinutes} minutes planned for the selected day`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-xs)] bg-accent-muted text-accent">
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6.5 9.5v5M17.5 9.5v5M3.5 11v2M20.5 11v2M6.5 12h11" />
                  </svg>
                </span>
                <span className="hidden sm:inline">Workout day</span>
                <span className="rounded-[var(--radius-xs)] border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs font-semibold text-text-primary">{selectedActivityPlan.workoutMinutes}m</span>
              </span>
            )}
          </div>

          <div className="relative flex items-center gap-2">
            <div
              className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2"
              title={`Step target for ${formatDayTitle(day)}`}
              aria-label={`Step target for ${formatDayTitle(day)} is ${dailyStepGoal.toLocaleString("en-US")} steps`}
            >
              <svg className="h-3.5 w-3.5 shrink-0 text-success" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8.2 12.3c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" />
                <path d="M15.8 3.7c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" />
              </svg>
              <span className="flex items-baseline gap-1 text-xs">
                <span className="font-mono font-semibold text-text-primary">{dailyStepGoal.toLocaleString("en-US")}</span>
                <span className="font-medium text-text-tertiary">step goal</span>
              </span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                const input = e.currentTarget.querySelector("input");
                if (input) {
                  if ("showPicker" in HTMLInputElement.prototype) {
                    try {
                      input.showPicker();
                    } catch {
                      input.focus();
                    }
                  } else {
                    input.focus();
                  }
                }
              }}
              className="relative flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2 text-xs text-text-primary transition-colors hover:border-border-strong hover:bg-surface-overlay"
            >
              <span className="font-medium text-text-secondary">
                {formatDayTitle(day)}
              </span>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 text-text-tertiary"
              >
                <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                <line x1="16" x2="16" y1="2" y2="6" />
                <line x1="8" x2="8" y1="2" y2="6" />
                <line x1="3" x2="21" y1="10" y2="10" />
              </svg>
              <input
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                aria-label="Select date"
              />
            </button>
          </div>
        </div>

        {!isFutureDay && (
          <LogReminderCard
            reminders={logReminders}
            day={day}
            onAction={handleReminderAction}
          />
        )}

        {/* Daily Nutrition Balance Row */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1.25fr_repeat(3,minmax(0,1fr))]">
          {/* Main Calorie Block */}
          <div
            className="relative flex min-h-40 flex-col justify-between overflow-hidden rounded-[var(--radius-md)] border p-5"
            style={{
              borderColor: isPenalized ? "rgba(211, 154, 163, 0.4)" : "var(--border-accent)",
              background: isPenalized
                ? "linear-gradient(145deg, rgba(211, 154, 163, 0.12), var(--surface) 65%)"
                : "linear-gradient(145deg, rgba(111, 168, 220, 0.14), var(--surface) 65%)",
            }}
          >
            <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full border-[22px] border-accent/5" />
            <div className="relative">
              <div className="flex items-center justify-between text-xs font-medium">
                <span className="flex items-center gap-2 uppercase tracking-[0.12em] text-text-tertiary"><span className={`h-2 w-2 rounded-full ${isPenalized ? "bg-danger" : "bg-accent"}`} />Calories</span>
                <span className={isPenalized ? "text-danger font-semibold" : "text-accent font-semibold"}>
                  {isOver ? ` +${calDifference} kcal over` : ` ${calDifference} kcal left`}
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1.5">
                <span className="font-mono text-4xl font-bold tracking-tight text-text-primary">
                  {roundToSingleDecimal(totals.calories)}
                </span>
                <span className="text-xs font-mono text-text-tertiary">
                  {` / ${roundToSingleDecimal(target)} kcal`}
                </span>
                {caffeineAllowanceKcal > 0 && (
                  <span
                    className="text-xs font-mono text-warning"
                    title="Extra burn from today's caffeine, already included in the target above."
                  >
                    {`caffeine +${caffeineAllowanceKcal} kcal`}
                  </span>
                )}
              </div>
              {showTaper && (
                <p className="mt-2 text-[11px] leading-relaxed text-text-tertiary">
                  {`Deficit week ${taper.weeksInDeficit}`}
                  {taper.phaseStartDay && ` since ${formatDayCompact(taper.phaseStartDay)}`}
                  {taper.addedBackKcal > 0 && ` · ${taper.addedBackKcal} kcal above your opening target`}
                  {taper.atFloor
                    ? " · holds here"
                    : taper.nextIncreaseKcal > 0
                      ? ` · +${taper.nextIncreaseKcal} kcal next week`
                      : ` · rises from week ${TAPER_GRACE_WEEKS + 1}`}
                </p>
              )}
            </div>

            <div className="relative mt-5 space-y-1.5">
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                {isPenalized ? (
                  <div className="absolute inset-0 bg-danger" />
                ) : (
                  <>
                    <div className="absolute inset-0" style={{ background: calorieRainbow }} />
                    <div
                      className="absolute inset-y-0 right-0 bg-surface-raised transition-all duration-500"
                      style={{ width: `${100 - caloriePercent}%` }}
                    />
                  </>
                )}
              </div>
              <div className="flex justify-between text-[11px] font-mono text-text-tertiary">
                <span>Consumed</span>
                <span style={isPenalized ? { color: "var(--danger)" } : undefined}>{caloriePercentRaw}%</span>
              </div>
            </div>
          </div>

          {/* Macro Blocks */}
          <MacroTile
            name="Protein"
            consumedG={totals.protein}
            targetG={targetMacros.proteinG}
            color="var(--macro-protein)"
          />
          <MacroTile
            name="Carbohydrates"
            consumedG={totals.carbs}
            targetG={targetMacros.carbsG}
            color="var(--macro-carbs)"
          />
          <MacroTile
            name="Fats"
            consumedG={totals.fat}
            targetG={targetMacros.fatG}
            color="var(--macro-fat)"
          />
        </div>

        {isWithinTolerance && (
          <p className="rounded-[var(--radius-md)] border border-border bg-surface-raised/60 p-3 text-xs text-text-tertiary">
            {isOver ? `${calDifference} kcal over` : `${calDifference} kcal under`} the target, inside the
            {" "}{CALORIE_TOLERANCE_KCAL} kcal tolerance. This counts as on target, so no penalty is carried over.
          </p>
        )}

        {isPenalized && (() => {
          // New debt is scored against base plus bonuses, never against an
          // already penalized target. Otherwise normal eating on a 500 kcal
          // day mints fresh 1000 kcal debt forever.
          const foodBonusForDay = allFoodCarryovers
            .filter((item) => item.forDay === day && item.adjustmentKcal > 0)
            .reduce((sum, item) => sum + item.adjustmentKcal, 0);
          const activityBonusForDay = allActivityCarryovers
            .filter((item) => item.forDay === day && item.adjustmentKcal > 0)
            .reduce((sum, item) => sum + item.adjustmentKcal, 0);
          const unpenalizedTarget =
            Math.max(0, Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + foodBonusForDay) + activityBonusForDay) +
            caffeineAllowanceKcal;
          const penalty = calculateOveragePenaltyKcal(totals.calories, unpenalizedTarget);
          if (penalty <= 0) {
            return (
              <div role="status" className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/6 p-4">
                <h3 className="text-sm font-semibold text-text-primary">Over today reduced target, no new debt</h3>
                <p className="mt-1 text-xs text-text-secondary">
                  You are {caloriePercentRaw}% of today reduced target ({calDifference} kcal over {target} kcal). Because you are still within your base target of {unpenalizedTarget} kcal, this does not add a new penalty. Keep logging normally and the target recovers tomorrow.
                </p>
              </div>
            );
          }
          const startDay = tomorrowISO;
          const otherCarryovers = [
            ...allFoodCarryovers.filter((item) => item.sourceDay !== day),
            ...allActivityCarryovers,
          ];
          const schedule = distributePenalty({ penaltyKcal: penalty, startDay, baseTarget: baseTargetToday, floor: PENALTY_FLOOR_KCAL, existing: otherCarryovers });
          if (schedule.length === 0) {
            return (
              <div role="status" className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/6 p-4">
                <h3 className="text-sm font-semibold text-text-primary">Over target, nothing new added</h3>
                <p className="mt-1 text-xs text-text-secondary">
                  You are {caloriePercentRaw}% of your daily target, {calDifference} kcal over. There is no room to schedule more penalty, so nothing new is added. Keep logging normally and the target recovers.
                </p>
              </div>
            );
          }
          const isSingleDay = schedule.length === 1;
          return (
            <div role="alert" className="rounded-[var(--radius-md)] border border-danger/30 bg-danger-bg p-4">
              <h3 className="text-sm font-semibold text-danger">Calorie target exceeded</h3>
              <p className="mt-1 text-xs text-text-secondary">
                You are {caloriePercentRaw}% of your daily target, {calDifference} kcal over. That is past the {CALORIE_TOLERANCE_KCAL} kcal tolerance, so {penalty} kcal will be applied as a penalty starting tomorrow {startDay}.
                {isSingleDay
                  ? ` Tomorrow target will be reduced by ${penalty} kcal to ${Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + schedule[0].adjustmentKcal)} kcal.`
                  : ` Penalty of ${penalty} kcal is paid off as fast as the ${PENALTY_FLOOR_KCAL} kcal floor allows, over ${schedule.length} days:`}
              </p>
              {!isSingleDay && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-text-secondary">
                  {schedule.map((item) => (
                    <li key={item.forDay}>
                      {item.forDay}: {Math.abs(item.adjustmentKcal)} kcal penalty, target {Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + item.adjustmentKcal)} kcal
                    </li>
                  ))}
                </ul>
              )}
              {isSingleDay && schedule[0] && baseTargetToday + schedule[0].adjustmentKcal < PENALTY_FLOOR_KCAL && (
                <p className="mt-1 text-xs text-text-tertiary">Minimum {PENALTY_FLOOR_KCAL} kcal will be respected.</p>
              )}
            </div>
          );
        })()}

        {foodCarryover !== 0 && (() => {
          const futurePenaltyRows = allFoodCarryovers.filter((item) => item.forDay > day && item.adjustmentKcal < 0);
          const futurePenalties = mergeCarryovers([], futurePenaltyRows);
          // One day can carry debt from several source days. Merging summed the
          // kcal but kept a single label, so a backlog built up over a week read
          // as though one meal caused all of it.
          const sourcesByDay = new Map<string, string[]>();
          for (const item of futurePenaltyRows) {
            if (!item.sourceDay) continue;
            const seen = sourcesByDay.get(item.forDay) ?? [];
            if (!seen.includes(item.sourceDay)) seen.push(item.sourceDay);
            sourcesByDay.set(item.forDay, seen);
          }
          const todayTargetWithCarry = Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + foodCarryover + activityCarryover) + caffeineAllowanceKcal;
          return (
            <div role="status" className={`rounded-[var(--radius-md)] border p-4 ${foodCarryover < 0 ? "border-danger/30 bg-danger-bg" : "border-accent/30 bg-accent-muted"}`}>
              <p className="text-xs text-text-secondary">
                {foodCarryover > 0
                  ? `Today target includes +${foodCarryover} kcal carried over from yesterday.`
                  : `Penalty applied. Today ${day} target is reduced by ${Math.abs(foodCarryover)} kcal to ${todayTargetWithCarry} kcal to balance earlier excess. Base target was ${baseTargetToday} kcal.`}
              </p>
              {futurePenalties.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs font-medium text-text-secondary">Remaining penalty will continue:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-text-tertiary">
                    {futurePenalties.slice(0, 5).map((item) => (
                      <li key={item.forDay}>
                        {item.forDay}: {Math.abs(item.adjustmentKcal)} kcal, target {Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + item.adjustmentKcal + getActivityCarryoverForDay(profile, item.forDay)) + (caffeineAllowances.get(item.forDay) ?? 0)} kcal{(sourcesByDay.get(item.forDay) ?? []).length > 0 ? ` from ${[...(sourcesByDay.get(item.forDay) ?? [])].sort().join(", ")}` : ""}
                      </li>
                    ))}
                  </ul>
                  {futurePenalties.length > 5 && <p className="mt-1 text-xs text-text-tertiary">And {futurePenalties.length - 5} more days.</p>}
                </div>
              )}
            </div>
          );
        })()}

        {(activityCarryover !== 0 || futureActivityPenalties.length > 0) && (
          <div role="status" className={`rounded-[var(--radius-md)] border p-4 ${appliedActivityCarryover > 0 ? "border-success/25 bg-success/6" : appliedActivityCarryover < 0 ? "border-warning/25 bg-warning/6" : "border-border bg-surface"}`}>
            {appliedActivityCarryover !== 0 && (
              <p className="text-xs text-text-secondary">
                Activity balance {appliedActivityCarryover > 0 ? `adds ${appliedActivityCarryover} kcal to` : `removes ${Math.abs(appliedActivityCarryover)} kcal from`} today&apos;s target. Today&apos;s combined target is {target} kcal.
              </p>
            )}
            {futureActivityPenalties.length > 0 && (
              <div className={appliedActivityCarryover !== 0 ? "mt-2" : ""}>
                <p className="text-xs font-medium text-text-secondary">Remaining activity penalty will continue:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-text-tertiary">
                  {futureActivityPenalties.slice(0, 5).map((item) => (
                    <li key={item.forDay}>
                      {item.forDay}: {Math.abs(item.adjustmentKcal)} kcal, combined target {Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + getFoodCarryoverForDay(profile, item.forDay) + getActivityCarryoverForDay(profile, item.forDay))} kcal
                    </li>
                  ))}
                </ul>
                {futureActivityPenalties.length > 5 && <p className="mt-1 text-xs text-text-tertiary">And {futureActivityPenalties.length - 5} more days.</p>}
              </div>
            )}
            {isActivityCapped && (
              <p className="mt-2 text-[11px] leading-relaxed text-warning">
                Intended change was {activityCarryover > 0 ? `+${activityCarryover}` : `${activityCarryover}`} kcal, but the minimum safe target is {carryoverFloor} kcal (60% of estimated TDEE or 1200/1500 kcal). Only {appliedActivityCarryover > 0 ? `+${appliedActivityCarryover}` : `${appliedActivityCarryover}`} kcal was applied. Base target was {baseTarget} kcal.
              </p>
            )}
            {activityCarryover !== appliedActivityCarryover && appliedActivityCarryover !== 0 && Math.abs(activityCarryover) > Math.abs(appliedActivityCarryover) && (
              <p className="mt-1 text-[11px] text-text-tertiary">
                Stacked penalties are combined, but the safety floor prevents the target from dropping further today.
              </p>
            )}
          </div>
        )}

        {activityStepCarryover !== 0 && (
          <div role="status" className={`rounded-[var(--radius-md)] border p-4 ${activityStepCarryover > 0 ? "border-warning/25 bg-warning/6" : "border-success/25 bg-success/6"}`}>
            <p className="text-xs text-text-secondary">
              Step balance {activityStepCarryover > 0 ? `adds ${activityStepCarryover.toLocaleString("en-US")} steps to` : `removes ${Math.abs(activityStepCarryover).toLocaleString("en-US")} steps from`} today&apos;s target.
            </p>
          </div>
        )}

        {canCarryOver && (
          <div role="status" className="rounded-[var(--radius-md)] border border-border bg-surface p-4">
            <h3 className="text-sm font-semibold text-text-primary">Carry the shortfall to tomorrow?</h3>
            <p className="mt-1 text-xs text-text-secondary">
              You ate {Math.abs(diff)} kcal under target. Tomorrow target can be increased by {Math.abs(diff)} kcal.
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={applyCarryover}>Add {Math.abs(diff)} kcal to tomorrow</Button>
              <Button variant="ghost" size="sm" onClick={dismissCarryover}>No thanks</Button>
            </div>
          </div>
        )}

        {/* Tab Bar */}
        <nav id="dashboard-tabs" aria-label="Dashboard sections" className="-mx-4 flex gap-1 overflow-x-auto border-y border-border bg-surface/45 px-4 py-2 sm:mx-0 sm:rounded-[var(--radius-md)] sm:border sm:px-2 scroll-mt-20">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`relative inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-3.5 py-2.5 text-xs font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                tab === t.id ? "bg-accent/12 text-accent" : "text-text-tertiary hover:bg-surface-raised hover:text-text-primary"
              }`}
            >
              <TabIcon id={t.id} />
              {t.label}
            </button>
          ))}
        </nav>

        <div key={tab}>
          {tab === "progress" && (
            <ProgressPanel profile={profile} adherence={adherence} plan={plan} remainingDays={remainingDays} />
          )}

          {tab === "plan" && <PlanPanel key={profile.id} profile={profile} />}

          {tab === "coach" && (
            <CoachPanel
              profile={profile}
              day={day}
              remainingCalories={remainingCalories}
              onOpenSettings={() => setShowSettings(true)}
            />
          )}

          {tab === "measurement" && (
            <MeasurementForm key={`${profile.id}:${day}`} profile={profile} day={day} baseTarget={baseTargetToday} />
          )}

          {tab === "trajectory" && <TrajectoryPanel profile={profile} />}

          {tab === "food" && (
            <div data-testid="food-log-section" className="grid grid-cols-1 items-start gap-6 scroll-mt-20 lg:grid-cols-12">
            {/* Left Column: AI Food Logger */}
            <div className="lg:sticky lg:top-24 lg:col-span-5">
              <Card className="overflow-hidden border-accent/15">
                <CardHeader
                  title="Log Food"
                  description="Describe, speak, paste, or photograph food, then review the estimate"
                  icon={<CameraIcon className="h-4 w-4" />}
                />
                <div className="p-5">
                  <FoodUpload key={uploadSession} profileId={profile.id} onAnalyzed={handleAnalyzed} />

                  {pendingItems && pendingTotals && (
                    <div className="mt-5 flex flex-col gap-4 border-t border-border pt-5">
                      <div>
                        <label className="text-xs font-medium text-text-secondary">
                          Meal Title
                        </label>
                        <input
                          value={mealName}
                          onChange={(e) => setMealName(e.target.value)}
                          placeholder="e.g. Grilled Chicken Salad"
                          className="mt-1 h-9 w-full rounded-[var(--radius-sm)] border border-border bg-surface-raised px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
                        />
                      </div>

                      <div className="rounded-[var(--radius-sm)] border border-accent/15 bg-accent/8 p-3.5">
                        <div className="flex items-center justify-between gap-3 font-mono text-xs">
                          <span className="font-bold text-accent">{formatKcal(pendingTotals.calories)} kcal</span>
                          <span className="text-text-tertiary">
                            P {formatGrams(pendingTotals.proteinG)}g · C {formatGrams(pendingTotals.carbsG)}g · F {formatGrams(pendingTotals.fatG)}g
                          </span>
                        </div>
                        {pendingTotals.caffeineMg > 0 && (
                          <p className="mt-2 border-t border-accent/15 pt-2 font-mono text-[11px] text-warning">
                            + {Math.round(pendingTotals.caffeineMg)} mg caffeine, added to Daily Check In when you save
                          </p>
                        )}
                      </div>

                      {/* Detected Items */}
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-text-tertiary">
                          Detected Items ({pendingItems.length})
                        </span>
                        <div className="divide-y divide-border overflow-hidden rounded-[var(--radius-sm)] border border-border bg-surface-raised/40">
                          {pendingItems.map((item, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between p-2.5 text-xs"
                            >
                              <div>
                                <div className="font-medium text-text-primary">{item.name}</div>
                                <div className="text-[11px] text-text-tertiary">{item.quantity}</div>
                              </div>
                              <div className="text-right font-mono">
                                <div className="font-semibold text-text-primary">{formatKcal(item.calories)} kcal</div>
                                <div className="text-[10px] text-text-tertiary">
                                  P{formatGrams(item.proteinG)} C{formatGrams(item.carbsG)} F{formatGrams(item.fatG)}
                                </div>
                                {item.caffeineMg !== undefined && item.caffeineMg > 0 && (
                                  <div className="text-[10px] text-warning">{Math.round(item.caffeineMg)} mg caffeine</div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {pendingModel && (
                        <div className="flex items-center justify-between text-xs text-text-tertiary">
                          <span>Model:</span>
                          <span className="font-mono text-accent">{pendingModel}</span>
                        </div>
                      )}

                      <div className="rounded-[var(--radius-md)] border border-success/20 bg-gradient-to-br from-success/10 via-surface-raised/80 to-surface-raised p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
                        <div className="mb-3 flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-success/25 bg-success/15 text-success">
                            <CheckIcon className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-text-primary">Ready to save</p>
                            <p className="text-[11px] text-text-tertiary">Add this estimate to your daily totals.</p>
                          </div>
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                          <Button type="button" onClick={commitEntry} variant="success" size="md" className="w-full">
                            <CheckIcon className="h-4 w-4" />
                            Save Entry
                          </Button>
                          <Button type="button" onClick={cancelPending} variant="danger" size="md" className="min-w-27">
                            <XIcon className="h-4 w-4" />
                            Cancel
                          </Button>
                        </div>
                      </div>
                      {saveError && <p role="alert" className="text-xs text-danger">{saveError}</p>}
                    </div>
                  )}
                </div>
              </Card>
              <ManualMealForm profileId={profile.id} day={day} />
              <GeminiQuotaPanel profileId={profile.id} />
            </div>

            {/* Right Column: Logged Meals */}
            <div className="lg:col-span-7">
              <Card className="overflow-hidden">
                <CardHeader
                  title={`Recorded Meals (${dayEntries.length})`}
                  description={
                    dayEntries.length === 0
                      ? "No meals recorded for this date."
                      : `${formatKcal(totals.calories)} kcal logged${isToday ? " today" : " on this day"}.${dayFoodCaffeineMg > 0 ? ` ${dayFoodCaffeineMg} mg caffeine from meals.` : ""}`
                  }
                />
                <div className="p-5">
                  {dayEntries.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border bg-surface-raised/30 px-5 py-14 text-center text-text-tertiary">
                      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius-md)] border border-accent/15 bg-accent/10 text-accent">
                        <CameraIcon className="h-5 w-5" />
                      </div>
                      <p className="text-sm font-medium text-text-primary">
                        No meals recorded
                      </p>
                      <p className="max-w-xs text-xs text-text-tertiary mt-1">
                        Describe a food or add a photo on the left to estimate macros and calories with Gemini.
                      </p>
                    </div>
                  ) : (
                    <ul role="list" className="flex flex-col gap-3">
                      {dayEntries.map((e) => (
                        <li
                          key={e.id}
                          className="group flex items-center gap-2 rounded-[var(--radius-md)] border border-border bg-gradient-to-r from-surface-raised/70 to-surface p-2 transition-all hover:border-accent/30 hover:shadow-[0_10px_28px_rgba(0,0,0,0.14)]"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedEntry(e)}
                            aria-label={`View details for ${e.mealName}`}
                            className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-[var(--radius-sm)] p-1.5 text-left outline-none transition-colors hover:bg-surface-raised/60 focus-visible:ring-2 focus-visible:ring-accent sm:items-center"
                          >
                            <EntryImage imageId={e.imageId} legacyImageUrl={e.imageUrl} alt="" />

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <h3 className="truncate text-sm font-semibold text-text-primary">
                                  {e.mealName}
                                </h3>
                                <span className="rounded-full border border-accent/15 bg-accent-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">
                                  {formatKcal(e.totalCalories)} kcal
                                </span>
                              </div>

                              <p className="text-xs font-mono text-text-tertiary mt-0.5">
                                Protein {formatGrams(e.totalProteinG)}g · Carbs {formatGrams(e.totalCarbsG)}g · Fat {formatGrams(e.totalFatG)}g
                              </p>

                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {e.notes && (
                                  <span className="inline-flex items-center rounded-full border border-accent/20 bg-accent/8 px-2 py-0.5 text-[10px] font-medium text-accent">
                                    Note saved
                                  </span>
                                )}
                                {e.items.map((it, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center rounded-full border border-border-subtle bg-surface px-2 py-0.5 text-[10px] text-text-secondary"
                                  >
                                    {it.name} ({formatKcal(it.calories)} kcal)
                                  </span>
                                ))}
                              </div>
                            </div>
                            <span className="hidden shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-tertiary transition-colors group-hover:text-accent sm:inline-flex">
                              Details
                              <ArrowRightIcon className="h-3.5 w-3.5" />
                            </span>
                          </button>

                          <div className="shrink-0">
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => setDeletingEntry(e)}
                              aria-label={`Delete meal ${e.mealName}`}
                              className="text-text-tertiary hover:text-danger"
                            >
                              <TrashIcon className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            </div>
            </div>
          )}
        </div>
      </main>
      <ConfirmDialog
        open={deletingEntry !== null}
        title="Delete meal?"
        description={deletingEntry ? `Delete "${deletingEntry.mealName}" and its nutrition details?` : ""}
        onCancel={() => setDeletingEntry(null)}
        onConfirm={confirmRemoveEntry}
      />
      <MealDetailDialog entry={selectedEntry} onClose={() => setSelectedEntry(null)} />
    </div>
  );
}

/** Month and day only: a phase anchor months back reads better without a weekday. */
function formatDayCompact(dayISO: string): string {
  const [y, m, d] = dayISO.split("-").map(Number);
  if (!y || !m || !d) return dayISO;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatDayTitle(dayISO: string): string {
  const [y, m, d] = dayISO.split("-").map(Number);
  if (!y || !m || !d) return dayISO;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

"use client";

import { useEffect, useMemo, useState } from "react";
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
import { ConfirmDialog } from "./ui";
import { FoodUpload } from "./FoodUpload";
import { ManualMealForm } from "./ManualMealForm";
import { LogReminderCard, useLogReminders } from "./LogReminders";
import { useAutoBackup } from "./AutoBackup";
import { useAutoSync } from "./AutoSync";
import { MeasurementForm, ProgressPanel } from "./TrackingPanel";
import { TrajectoryPanel } from "./TrajectoryPanel";
import {
  calculateWeeklyAdherence,
  calculateWeightTrend,
  calorieDayStatus,
  carryoversEqual,
  getAllFoodCarryovers,
  getFoodCarryoverForDay,
  mergeCarryovers,
  PENALTY_FLOOR_KCAL,
  reconcilePenaltyCarryovers,
  shouldOfferCarryover,
  stampEntryBaseTargets,
} from "@/lib/tracking";
import { calculateAdaptivePlan, profileWithLatestMeasurement } from "@/lib/adaptive";
import { activityCarryoversEqual, activityPlanForLevel, caffeineAllowanceByDay, foodCaffeineMgForDay, getActivityCarryoverForDay, getAllActivityCarryovers, isScheduledWorkoutDay, normalizeActivityCarryovers, sumItemCaffeineMg } from "@/lib/activity";
import { ProfileSettings } from "./ProfileSettings";
import { PlanPanel } from "./PlanPanel";
import { MealDetailDialog } from "./MealDetailDialog";
import { GeminiQuotaPanel } from "./GeminiQuotaPanel";
import CoachPanel from "./CoachPanel";
import { roundToSingleDecimal } from "@/lib/format";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { AppTopBar } from "./AppTopBar";
import { BottomNav } from "./BottomNav";
import { DayNavigator, shiftDayISO } from "./DayNavigator";
import { DayNotices } from "./DayNotices";
import { DayStats } from "./DayStats";
import { DaySummary } from "./DaySummary";
import { MealList } from "./MealList";
import { MealReview } from "./MealReview";
import { useScreenNavigation, type Screen } from "./navigation";

const SCREEN_TITLES: Record<Screen, MessageKey> = {
  today: "screen.today",
  progress: "screen.progress",
  add: "screen.add",
  checkin: "screen.checkin",
  plan: "screen.plan",
  settings: "screen.settings",
};

/** A section heading inside a screen that stacks two panels. */
function ScreenSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="px-1 pt-2 text-xl font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{title}</h2>
      {children}
    </section>
  );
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
  const { t, day: formatDay } = useI18n();
  const { screen, navigate, goBack } = useScreenNavigation();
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
    setMealName(items[0]?.name ?? t("review.defaultName"));
  }

  async function commitEntry() {
    if (!pendingItems || !pendingTotals) return;
    const id = createId();
    const entry: FoodEntry = {
      id,
      profileId: profile.id,
      createdAt: new Date().toISOString(),
      day,
      mealName: mealName.trim() || t("review.defaultName"),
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
    try {
      await saveEntryWithImage(entry, pendingImage ? dataUrlToBlob(pendingImage) : null);
      cancelPending();
      navigate("today");
    } catch {
      setSaveError(t("review.saveError"));
    }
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

  const isToday = day === today;
  const isFutureDay = day > today;
  const caloriePercentRaw = target > 0 ? Math.round((totals.calories / target) * 100) : 0;
  // Being over the target is not the same as being penalised: the tolerance band
  // absorbs a small miss, so the alarm styling and the alert follow the penalty.
  const { differenceKcal: calDifference, isOver, isPenalized, isWithinTolerance } =
    calorieDayStatus(totals.calories, target);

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

  const tomorrowISO = shiftDayISO(day, 1);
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
    if (kind === "food") {
      navigate("add");
      return;
    }
    navigate("checkin");
    // The weigh in form sits below the activity panel, so bring the right form
    // into view once the screen has mounted.
    window.setTimeout(() => {
      const target = document.querySelector(`[data-testid="${kind === "activity" ? "activity-balance-section" : "measurement-section"}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  const dayLabel = formatDay(day, { weekday: "long", day: "numeric", month: "long" });
  const carryOverOffer = canCarryOver ? Math.abs(diff) : null;

  if (screen === "settings") {
    return <ProfileSettings profile={profile} onClose={goBack} />;
  }

  return (
    <div className="min-h-screen">
      <AppTopBar
        profile={profile}
        title={t(SCREEN_TITLES[screen])}
        targetKcal={target}
        onSwitchProfile={signOut}
        onOpenSettings={() => navigate("settings")}
      />

      <main
        className="mx-auto max-w-lg space-y-4 px-4 pt-4"
        style={{ paddingBottom: "calc(var(--bottom-nav-height) + var(--safe-bottom) + 2rem)" }}
      >
        {screen === "today" && (
          <>
            <DayNavigator day={day} today={today} onChange={setDay} />
            {!isFutureDay && <LogReminderCard reminders={logReminders} day={day} onAction={handleReminderAction} />}
            <DaySummary
              consumedKcal={roundToSingleDecimal(totals.calories)}
              targetKcal={target}
              differenceKcal={calDifference}
              isOver={isOver}
              isPenalized={isPenalized}
              percent={caloriePercentRaw}
              caffeineAllowanceKcal={caffeineAllowanceKcal}
              taper={taper}
              showTaper={showTaper}
              totals={totals}
              targets={targetMacros}
            />
            <DayStats
              stepGoal={dailyStepGoal}
              workoutMinutes={selectedDayIsWorkoutDay ? selectedActivityPlan.workoutMinutes : null}
              goalPercent={goalProgress}
              remainingDays={remainingDays}
              onOpenCheckIn={() => navigate("checkin")}
              onOpenProgress={() => navigate("progress")}
              onOpenPlan={() => navigate("plan")}
            />
            <DayNotices
              profile={profile}
              day={day}
              tomorrow={tomorrowISO}
              consumedKcal={totals.calories}
              targetKcal={target}
              baseTargetToday={baseTargetToday}
              percent={caloriePercentRaw}
              differenceKcal={calDifference}
              isOver={isOver}
              isPenalized={isPenalized}
              isWithinTolerance={isWithinTolerance}
              foodCarryovers={allFoodCarryovers}
              activityCarryovers={allActivityCarryovers}
              foodCarryoverKcal={foodCarryover}
              activityCarryoverKcal={activityCarryover}
              futureActivityPenalties={futureActivityPenalties}
              caffeineAllowanceKcal={caffeineAllowanceKcal}
              caffeineAllowances={caffeineAllowances}
              stepCarryover={activityStepCarryover}
              carryOverOffer={carryOverOffer}
              onApplyCarryover={applyCarryover}
              onDismissCarryover={dismissCarryover}
            />
            <MealList
              entries={dayEntries}
              totalKcal={totals.calories}
              caffeineMg={dayFoodCaffeineMg}
              onOpen={setSelectedEntry}
              onDelete={setDeletingEntry}
              onAdd={() => navigate("add")}
            />
          </>
        )}

        {screen === "add" && (
          <div data-testid="food-log-section" className="space-y-4">
            <DayNavigator day={day} today={today} onChange={setDay} />
            <FoodUpload key={uploadSession} profileId={profile.id} onAnalyzed={handleAnalyzed} />
            <ManualMealForm profileId={profile.id} day={day} />
            {pendingItems && pendingTotals && (
              <MealReview
                items={pendingItems}
                totals={pendingTotals}
                mealName={mealName}
                onMealNameChange={setMealName}
                model={pendingModel}
                dayLabel={dayLabel}
                saveError={saveError}
                onSave={() => void commitEntry()}
                onCancel={cancelPending}
              />
            )}
            <GeminiQuotaPanel profileId={profile.id} />
          </div>
        )}

        {screen === "progress" && (
          <>
            <ProgressPanel profile={profile} adherence={adherence} plan={plan} remainingDays={remainingDays} />
            <ScreenSection title={t("screen.advancedProgress")}>
              <TrajectoryPanel profile={profile} />
            </ScreenSection>
          </>
        )}

        {screen === "checkin" && (
          <>
            <DayNavigator day={day} today={today} onChange={setDay} />
            <MeasurementForm key={`${profile.id}:${day}`} profile={profile} day={day} baseTarget={baseTargetToday} />
          </>
        )}

        {screen === "plan" && (
          <>
            <PlanPanel key={profile.id} profile={profile} />
            <ScreenSection title={t("screen.coach")}>
              <CoachPanel
                profile={profile}
                day={day}
                remainingCalories={remainingCalories}
                onOpenSettings={() => navigate("settings")}
              />
            </ScreenSection>
          </>
        )}
      </main>

      <BottomNav screen={screen} onNavigate={navigate} />

      <ConfirmDialog
        open={deletingEntry !== null}
        title={t("meals.deleteTitle")}
        description={deletingEntry ? t("meals.deleteBody", { name: deletingEntry.mealName }) : ""}
        onCancel={() => setDeletingEntry(null)}
        onConfirm={confirmRemoveEntry}
      />
      <MealDetailDialog entry={selectedEntry} onClose={() => setSelectedEntry(null)} />
    </div>
  );
}

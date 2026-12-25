import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ImageRepository } from "./db";
import { avatarRepository, imageRepository, migrateLegacyEntryImage } from "./db";
import { parseActivityCheckIns, parseEntries, parseMeasurements, parseProfiles } from "./validation";
import type { Aggressiveness } from "./tracking";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, geminiQuotaDayISO, isGeminiModel, nextGeminiQuotaReset, type GeminiModel } from "./gemini-models";
import { parseRecipeRecommendations, type SavedRecipeRecommendation } from "./recipe";
import { parseWorkoutRecommendations, type SavedWorkoutRecommendation, type WorkoutPreferences } from "./workout";

// ==========================================
// TYPES AND DOMAIN MODELS
// ==========================================
export type ActivityLevel =
  | "sedentary"
  | "light"
  | "moderate"
  | "active"
  | "veryActive";

export type Goal = "lose" | "maintain" | "gain";

export interface ProfileMetrics {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  bodyFatPercent?: number;
  sex: "male" | "female";
  activityLevel: ActivityLevel;
}

export interface DietBreak {
  startDay: string;
  endDay: string;
}

export interface CalorieCarryover {
  forDay: string;
  adjustmentKcal: number;
  sourceDay?: string;
}

export type WorkoutIntensity = "light" | "moderate" | "hard";
export type WorkoutStatus = "done" | "missed";
export type ActivityBalanceChoice = "tomorrow" | "steps" | "bank";

export interface ActivityPlan {
  stepGoal: number;
  stepGoalCustomized?: boolean;
  workoutDays: number[];
  workoutMinutes: number;
  workoutIntensity: WorkoutIntensity;
}

export interface ActivityCarryover {
  forDay: string;
  sourceDay: string;
  adjustmentKcal: number;
  reason: "steps" | "workout" | "combined";
}

export interface ActivityStepCarryover {
  forDay: string;
  sourceDay: string;
  adjustmentSteps: number;
}

export interface ActivityCheckIn {
  profileId: string;
  day: string;
  steps?: number;
  workoutStatus?: WorkoutStatus;
  caffeineMg: number;
  lastCaffeineTime?: string;
  balanceChoice?: ActivityBalanceChoice;
  updatedAt: string;
}

export interface ForecastRevision {
  anchorDay: string;
  weightKg: number;
  bodyFatPercent?: number;
  firstBreakAfterWeeks: number;
  revisedAt: string;
}

export interface Profile {
  id: string;
  name: string;
  createdAt: string;
  metrics: ProfileMetrics;
  goal?: Goal;
  targetCalories?: number;
  dietAggressiveness?: Aggressiveness;
  targetWeightKg?: number;
  targetBodyFatPercent?: number;
  dietBreak?: DietBreak;
  calorieCarryover?: CalorieCarryover;
  calorieCarryovers?: CalorieCarryover[];
  activityPlan?: ActivityPlan;
  activityCarryover?: ActivityCarryover;
  activityCarryovers?: ActivityCarryover[];
  activityStepCarryover?: ActivityStepCarryover;
  carryoverDismissedDay?: string;
  forecastRevision?: ForecastRevision;
  forecastRevisionDismissedDay?: string;
  avatarImageId?: string;
  workoutPreferences?: WorkoutPreferences;
  /** True for the built in sample profiles. They can be deleted like any other profile. */
  isSample?: boolean;
}

export interface WeightMeasurement {
  profileId: string;
  date: string;
  weightKg: number;
  bodyFatPercent?: number;
}

export type Confidence = "high" | "medium" | "low";

export interface MacroResult {
  name: string;
  quantity: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Estimated caffeine for this item. Absent when the item carries none. */
  caffeineMg?: number;
  confidence: Confidence;
}

export interface FoodEntry {
  id: string;
  profileId: string;
  createdAt: string;
  day: string;
  mealName: string;
  notes?: string;
  imageUrl?: string;
  imageId?: string;
  items: MacroResult[];
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  /** Sum of the item caffeine estimates. Absent when the meal carries none. */
  totalCaffeineMg?: number;
  /** Unpenalized daily target the day carried when it ended. See stampEntryBaseTargets. */
  baseTargetKcal?: number;
  modelUsed?: string;
}

export interface GeminiAnalysisResponse {
  isFood?: boolean;
  items: MacroResult[];
  usedModel?: string;
  attemptedModels?: GeminiModel[];
  unavailableModels?: GeminiModel[];
}

export interface GeminiDailyScanUsage {
  day: string;
  counts: Record<GeminiModel, number>;
}

// ==========================================
// NUTRITION FORMULAS (BMR AND TDEE)
// ==========================================
const activityMultipliers: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  veryActive: 1.9,
};

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: "Sedentary (Desk job, little exercise)",
  light: "Lightly Active (1 to 3 workouts a week)",
  moderate: "Moderately Active (3 to 5 workouts a week)",
  active: "Very Active (6 to 7 intense workouts a week)",
  veryActive: "Athlete / Heavy Physical Job",
};

export function bmr(p: Profile): number {
  const { weightKg, heightCm, ageYears, sex, bodyFatPercent } = p.metrics;
  if (typeof bodyFatPercent === "number" && bodyFatPercent > 0 && bodyFatPercent < 100) {
    const leanMass = weightKg * (1 - bodyFatPercent / 100);
    return 370 + 21.6 * leanMass;
  }
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  if (sex === "female") return base - 161;
  return base + 5;
}

export function tdee(p: Profile): number {
  const level = p.metrics.activityLevel ?? "moderate";
  return bmr(p) * activityMultipliers[level];
}

// ==========================================
// LOCAL STORAGE STORE AND REACT HOOKS
// ==========================================
const KEY_PREFIX = "ht:";
const profilesKey = `${KEY_PREFIX}profiles`;
const activeProfileKey = `${KEY_PREFIX}activeProfile`;
const legacyGeminiApiKeyKey = `${KEY_PREFIX}geminiApiKey`;
const geminiApiKeyKey = (profileId: string) => `${KEY_PREFIX}geminiApiKey:${profileId}`;
const geminiScanUsageKey = (profileId: string) => `${KEY_PREFIX}geminiScanUsage:${profileId}`;
const entriesKey = (profileId: string) => `${KEY_PREFIX}entries:${profileId}`;
const measurementsKey = (profileId: string) => `${KEY_PREFIX}measurements:${profileId}`;
const activityCheckInsKey = (profileId: string) => `${KEY_PREFIX}activityCheckIns:${profileId}`;
const workoutRecommendationsKey = (profileId: string) => `${KEY_PREFIX}workoutRecommendations:${profileId}`;
const recipeRecommendationsKey = (profileId: string) => `${KEY_PREFIX}recipeRecommendations:${profileId}`;

type Listener = () => void;
const listeners = new Set<Listener>();

const EMPTY_PROFILES: Profile[] = [];
const EMPTY_ENTRIES: FoodEntry[] = [];
const EMPTY_ACTIVITY_CHECK_INS: ActivityCheckIn[] = [];
const EMPTY_WORKOUT_RECOMMENDATIONS: SavedWorkoutRecommendation[] = [];
const EMPTY_RECIPE_RECOMMENDATIONS: SavedRecipeRecommendation[] = [];

let cachedProfiles: Profile[] | null = null;
let cachedActiveProfileId: string | null | undefined = undefined;
let cachedActiveProfile: Profile | null = null;
const cachedGeminiApiKeys = new Map<string, string | null>();
const cachedGeminiScanUsage = new Map<string, GeminiDailyScanUsage>();
const cachedEntriesMap = new Map<string, FoodEntry[]>();
const cachedMeasurementsMap = new Map<string, WeightMeasurement[]>();
const cachedActivityCheckInsMap = new Map<string, ActivityCheckIn[]>();
const cachedWorkoutRecommendationsMap = new Map<string, SavedWorkoutRecommendation[]>();
const cachedRecipeRecommendationsMap = new Map<string, SavedRecipeRecommendation[]>();

function invalidateCache() {
  cachedProfiles = null;
  cachedActiveProfileId = undefined;
  cachedActiveProfile = null;
  cachedGeminiApiKeys.clear();
  cachedGeminiScanUsage.clear();
  cachedEntriesMap.clear();
  cachedMeasurementsMap.clear();
  cachedActivityCheckInsMap.clear();
  cachedWorkoutRecommendationsMap.clear();
  cachedRecipeRecommendationsMap.clear();
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  const handleStorage = () => {
    invalidateCache();
    listener();
  };
  if (isBrowser()) {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    listeners.delete(listener);
    if (isBrowser()) {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

function notify() {
  invalidateCache();
  listeners.forEach((l) => l());
}

/** Re-reads the caches after something changed the store from outside this module. */
export function notifyExternalChange(): void {
  notify();
}

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function readJSON<T>(key: string, fallback: T): T {
  if (!isBrowser()) return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class StorageError extends Error {
  constructor(public code: "unavailable" | "quota" | "write-failed", message = "Local storage operation failed") { super(message); this.name = "StorageError"; }
}
function storageError(error: unknown): StorageError { return new StorageError(error instanceof DOMException && error.name === "QuotaExceededError" ? "quota" : "write-failed"); }

function writeJSON(key: string, value: unknown) {
  if (!isBrowser()) return;
  localStorage.setItem(key, JSON.stringify(value));
}

export function listProfiles(): Profile[] {
  if (cachedProfiles === null) {
    cachedProfiles = parseProfiles(readJSON<unknown>(profilesKey, EMPTY_PROFILES));
  }
  return cachedProfiles;
}

export function saveProfiles(profiles: Profile[]) {
  try { writeJSON(profilesKey, profiles); } catch (error) { throw storageError(error); }
  notify();
}

export function getActiveProfileId(): string | null {
  if (!isBrowser()) return null;
  if (cachedActiveProfileId === undefined) {
    cachedActiveProfileId = localStorage.getItem(activeProfileKey);
  }
  return cachedActiveProfileId;
}

export function setActiveProfileId(id: string | null) {
  if (!isBrowser()) return;
  try { if (id === null) localStorage.removeItem(activeProfileKey); else localStorage.setItem(activeProfileKey, id); } catch (error) { throw storageError(error); }
  notify();
}

/** Interface language. Device local: sync leaves it out, so each device keeps its own. */
export type Language = "en" | "tr";
export const DEFAULT_LANGUAGE: Language = "en";
const languageKey = `${KEY_PREFIX}language`;

export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "tr";
}

export function getLanguage(): Language {
  if (!isBrowser()) return DEFAULT_LANGUAGE;
  try {
    const stored = localStorage.getItem(languageKey);
    return isLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function setLanguage(language: Language) {
  if (!isBrowser()) return;
  try { localStorage.setItem(languageKey, language); } catch (error) { throw storageError(error); }
  notify();
}

export function getGeminiApiKey(profileId: string): string | null {
  if (!isBrowser()) return null;
  if (!cachedGeminiApiKeys.has(profileId)) {
    let key = localStorage.getItem(geminiApiKeyKey(profileId));
    const legacyKey = localStorage.getItem(legacyGeminiApiKeyKey);
    if (!key && legacyKey && getActiveProfileId() === profileId) {
      try {
        localStorage.setItem(geminiApiKeyKey(profileId), legacyKey);
        localStorage.removeItem(legacyGeminiApiKeyKey);
        key = legacyKey;
      } catch {
        key = legacyKey;
      }
    }
    cachedGeminiApiKeys.set(profileId, key);
  }
  return cachedGeminiApiKeys.get(profileId) ?? null;
}

export function setGeminiApiKey(profileId: string, key: string | null) {
  if (!isBrowser()) return;
  try { if (key === null || key.trim() === "") localStorage.removeItem(geminiApiKeyKey(profileId)); else localStorage.setItem(geminiApiKeyKey(profileId), key.trim()); } catch (error) { throw storageError(error); }
  notify();
}

function emptyGeminiScanCounts(): Record<GeminiModel, number> {
  return Object.fromEntries(GEMINI_MODELS.map(model => [model, 0])) as Record<GeminiModel, number>;
}

export function getGeminiDailyScanUsage(profileId: string, day = geminiQuotaDayISO()): GeminiDailyScanUsage {
  const cacheKey = `${profileId}:${day}`;
  const cached = cachedGeminiScanUsage.get(cacheKey);
  if (cached) return cached;
  const raw = readJSON<unknown>(geminiScanUsageKey(profileId), null);
  const counts = emptyGeminiScanCounts();
  if (typeof raw === "object" && raw !== null) {
    const record = raw as Record<string, unknown>;
    if (record.day === day && typeof record.counts === "object" && record.counts !== null) {
      for (const [model, value] of Object.entries(record.counts)) {
        if (isGeminiModel(model) && typeof value === "number" && Number.isInteger(value) && value >= 0) {
          counts[model] = Math.min(value, DAILY_MODEL_SCAN_LIMIT);
        }
      }
    }
  }
  const usage = { day, counts };
  cachedGeminiScanUsage.set(cacheKey, usage);
  return usage;
}

export function recordGeminiModelAttempts(profileId: string, attemptedModels: readonly string[], unavailableModels: readonly string[] = [], day = geminiQuotaDayISO()): GeminiDailyScanUsage {
  const current = getGeminiDailyScanUsage(profileId, day);
  const counts = { ...current.counts };
  for (const model of attemptedModels) {
    if (isGeminiModel(model)) counts[model] = Math.min(DAILY_MODEL_SCAN_LIMIT, counts[model] + 1);
  }
  for (const model of unavailableModels) {
    if (isGeminiModel(model)) counts[model] = DAILY_MODEL_SCAN_LIMIT;
  }
  const usage = { day, counts };
  try { writeJSON(geminiScanUsageKey(profileId), usage); } catch (error) { throw storageError(error); }
  notify();
  cachedGeminiScanUsage.set(`${profileId}:${day}`, usage);
  return usage;
}

export function getActiveProfile(): Profile | null {
  if (cachedActiveProfile === null) {
    const id = getActiveProfileId();
    if (!id) return null;
    const profiles = listProfiles();
    cachedActiveProfile = profiles.find((p) => p.id === id) ?? null;
  }
  return cachedActiveProfile;
}

export function upsertProfile(profile: Profile) {
  const profiles = listProfiles();
  const exists = profiles.some((p) => p.id === profile.id);
  const next = exists
    ? profiles.map((p) => (p.id === profile.id ? profile : p))
    : [...profiles, profile];
  saveProfiles(next);
  notify();
}

export function clearForecastRevision(profileId: string) {
  const profile = listProfiles().find((item) => item.id === profileId);
  if (!profile || (!profile.forecastRevision && !profile.forecastRevisionDismissedDay)) return;
  upsertProfile({
    ...profile,
    forecastRevision: undefined,
    forecastRevisionDismissedDay: undefined,
  });
}

export async function deleteProfile(id: string, repository: ImageRepository = imageRepository, avatarRepo: ImageRepository = avatarRepository) {
  const entryIds = listEntries(id).map(entry => entry.id);
  const profiles = listProfiles().filter((p) => p.id !== id);
  saveProfiles(profiles);
  if (isBrowser()) {
    localStorage.removeItem(entriesKey(id));
    localStorage.removeItem(measurementsKey(id));
    localStorage.removeItem(activityCheckInsKey(id));
    localStorage.removeItem(workoutRecommendationsKey(id));
    localStorage.removeItem(recipeRecommendationsKey(id));
    localStorage.removeItem(geminiApiKeyKey(id));
    localStorage.removeItem(geminiScanUsageKey(id));
    if (getActiveProfileId() === id) {
      setActiveProfileId(null);
    }
  }
  await Promise.all([
    ...entryIds.map(entryId => repository.delete(entryId).catch(() => undefined)),
    avatarRepo.delete(id).catch(() => undefined),
  ]);
}

export function getProfileAvatarId(profileId: string): string {
  return profileId;
}

export function listEntries(profileId: string): FoodEntry[] {
  if (!cachedEntriesMap.has(profileId)) {
    const data = parseEntries(readJSON<unknown>(entriesKey(profileId), EMPTY_ENTRIES));
    cachedEntriesMap.set(profileId, data);
  }
  return cachedEntriesMap.get(profileId) ?? EMPTY_ENTRIES;
}

export async function migrateEntries(profileId: string, repository: ImageRepository = imageRepository): Promise<void> {
  const current = listEntries(profileId);
  const migrated = await Promise.all(current.map(entry => migrateLegacyEntryImage(entry, repository)));
  if (migrated.some((entry, index) => entry !== current[index])) saveEntries(profileId, migrated);
}

export function saveEntries(profileId: string, entries: FoodEntry[]) {
  try { writeJSON(entriesKey(profileId), entries); } catch (error) { throw storageError(error); }
  notify();
}

export function listMeasurements(profileId: string): WeightMeasurement[] {
  if (!cachedMeasurementsMap.has(profileId)) cachedMeasurementsMap.set(profileId, parseMeasurements(readJSON<unknown>(measurementsKey(profileId), [])));
  return cachedMeasurementsMap.get(profileId) ?? [];
}

export function saveMeasurements(profileId: string, measurements: WeightMeasurement[]) {
  try { writeJSON(measurementsKey(profileId), measurements); } catch (error) { throw storageError(error); }
  notify();
}

export function listActivityCheckIns(profileId: string): ActivityCheckIn[] {
  if (!cachedActivityCheckInsMap.has(profileId)) {
    cachedActivityCheckInsMap.set(
      profileId,
      parseActivityCheckIns(readJSON<unknown>(activityCheckInsKey(profileId), EMPTY_ACTIVITY_CHECK_INS)),
    );
  }
  return cachedActivityCheckInsMap.get(profileId) ?? EMPTY_ACTIVITY_CHECK_INS;
}

export function saveActivityCheckIns(profileId: string, checkIns: ActivityCheckIn[]) {
  try { writeJSON(activityCheckInsKey(profileId), checkIns); } catch (error) { throw storageError(error); }
  notify();
}

export function upsertActivityCheckIn(checkIn: ActivityCheckIn) {
  const current = listActivityCheckIns(checkIn.profileId);
  const next = [...current.filter((item) => item.day !== checkIn.day), checkIn]
    .sort((a, b) => a.day.localeCompare(b.day));
  saveActivityCheckIns(checkIn.profileId, next);
}

const MAX_SAVED_WORKOUT_RECOMMENDATIONS = 60;

function trimWorkoutRecommendations(recommendations: SavedWorkoutRecommendation[]): SavedWorkoutRecommendation[] {
  return [...recommendations]
    .sort((a, b) => a.day.localeCompare(b.day) || a.generatedAt.localeCompare(b.generatedAt))
    .slice(-MAX_SAVED_WORKOUT_RECOMMENDATIONS);
}

export function listWorkoutRecommendations(profileId: string): SavedWorkoutRecommendation[] {
  if (!cachedWorkoutRecommendationsMap.has(profileId)) {
    cachedWorkoutRecommendationsMap.set(
      profileId,
      trimWorkoutRecommendations(parseWorkoutRecommendations(readJSON<unknown>(workoutRecommendationsKey(profileId), EMPTY_WORKOUT_RECOMMENDATIONS))),
    );
  }
  return cachedWorkoutRecommendationsMap.get(profileId) ?? EMPTY_WORKOUT_RECOMMENDATIONS;
}

export function saveWorkoutRecommendations(profileId: string, recommendations: SavedWorkoutRecommendation[]) {
  const trimmed = trimWorkoutRecommendations(recommendations.filter((item) => item.profileId === profileId));
  try { writeJSON(workoutRecommendationsKey(profileId), trimmed); } catch (error) { throw storageError(error); }
  notify();
}

export function upsertWorkoutRecommendation(recommendation: SavedWorkoutRecommendation) {
  const current = listWorkoutRecommendations(recommendation.profileId);
  const next = [
    ...current.filter((item) => item.day !== recommendation.day),
    recommendation,
  ];
  saveWorkoutRecommendations(recommendation.profileId, next);
}

export function getWorkoutRecommendation(profileId: string, day: string): SavedWorkoutRecommendation | null {
  return listWorkoutRecommendations(profileId).find((item) => item.day === day) ?? null;
}

export function deleteWorkoutRecommendation(profileId: string, day: string) {
  const current = listWorkoutRecommendations(profileId);
  const next = current.filter((item) => item.day !== day);
  if (next.length === current.length) return;
  saveWorkoutRecommendations(profileId, next);
}

const MAX_SAVED_RECIPE_RECOMMENDATIONS = 60;

function trimRecipeRecommendations(recommendations: SavedRecipeRecommendation[]): SavedRecipeRecommendation[] {
  return [...recommendations]
    .sort((a, b) => a.day.localeCompare(b.day) || a.generatedAt.localeCompare(b.generatedAt))
    .slice(-MAX_SAVED_RECIPE_RECOMMENDATIONS);
}

export function listRecipeRecommendations(profileId: string): SavedRecipeRecommendation[] {
  if (!cachedRecipeRecommendationsMap.has(profileId)) {
    cachedRecipeRecommendationsMap.set(
      profileId,
      trimRecipeRecommendations(parseRecipeRecommendations(readJSON<unknown>(recipeRecommendationsKey(profileId), EMPTY_RECIPE_RECOMMENDATIONS))),
    );
  }
  return cachedRecipeRecommendationsMap.get(profileId) ?? EMPTY_RECIPE_RECOMMENDATIONS;
}

export function saveRecipeRecommendations(profileId: string, recommendations: SavedRecipeRecommendation[]) {
  const trimmed = trimRecipeRecommendations(recommendations.filter((item) => item.profileId === profileId));
  try { writeJSON(recipeRecommendationsKey(profileId), trimmed); } catch (error) { throw storageError(error); }
  notify();
}

export function upsertRecipeRecommendation(recommendation: SavedRecipeRecommendation) {
  const current = listRecipeRecommendations(recommendation.profileId);
  const next = [
    ...current.filter((item) => item.day !== recommendation.day),
    recommendation,
  ];
  saveRecipeRecommendations(recommendation.profileId, next);
}

export function getRecipeRecommendation(profileId: string, day: string): SavedRecipeRecommendation | null {
  return listRecipeRecommendations(profileId).find((item) => item.day === day) ?? null;
}

export function deleteRecipeRecommendation(profileId: string, day: string) {
  const current = listRecipeRecommendations(profileId);
  const next = current.filter((item) => item.day !== day);
  if (next.length === current.length) return;
  saveRecipeRecommendations(profileId, next);
}

export function addEntry(entry: FoodEntry) {
  saveEntries(entry.profileId, [...listEntries(entry.profileId), entry]);
}

export async function saveEntryWithImage(entry: FoodEntry, imageBlob: Blob | null, repository: ImageRepository = imageRepository): Promise<void> {
  if (imageBlob) {
    try { await repository.put(entry.id, imageBlob); } catch (error) { throw storageError(error); }
  }
  try { saveEntries(entry.profileId, [...listEntries(entry.profileId), entry]); }
  catch (error) { if (imageBlob) await repository.delete(entry.id).catch(() => undefined); throw error; }
}

export async function deleteEntry(profileId: string, entryId: string, repository: ImageRepository = imageRepository) {
  const entries = listEntries(profileId).filter((e) => e.id !== entryId);
  saveEntries(profileId, entries);
  await repository.delete(entryId).catch(() => undefined);
}

export function createId(): string {
  if (isBrowser() && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ==========================================
// DISK BACKUP SNAPSHOTS
// ==========================================

/** Every `ht:` key exactly as stored, for the local server to persist to disk. */
export function snapshotLocalData(): Record<string, string> {
  if (!isBrowser()) return {};
  const keys: Record<string, string> = {};
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(KEY_PREFIX)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) keys[key] = value;
  }
  return keys;
}

/**
 * Writes a snapshot back over the current store and returns how many keys
 * landed. Existing `ht:` keys the snapshot does not mention are removed, so the
 * result matches the backup rather than merging two states.
 */
export function restoreLocalData(keys: Record<string, string>): number {
  if (!isBrowser()) return 0;
  const incoming = Object.entries(keys).filter(([key]) => key.startsWith(KEY_PREFIX));
  try {
    for (const key of Object.keys(snapshotLocalData())) {
      if (!(key in keys)) localStorage.removeItem(key);
    }
    for (const [key, value] of incoming) localStorage.setItem(key, value);
  } catch (error) {
    throw storageError(error);
  }
  notify();
  return incoming.length;
}

const getServerProfilesSnapshot = () => EMPTY_PROFILES;
const getServerActiveProfileSnapshot = () => null;
const getServerEntriesSnapshot = () => EMPTY_ENTRIES;
const getServerApiKeySnapshot = () => null;
const getServerMeasurementsSnapshot = () => EMPTY_ENTRIES as unknown as WeightMeasurement[];
const getServerActivityCheckInsSnapshot = () => EMPTY_ACTIVITY_CHECK_INS;
const getServerWorkoutRecommendationSnapshot = () => null;
const getServerRecipeRecommendationSnapshot = () => null;

export function useProfiles(): Profile[] {
  return useSyncExternalStore(
    subscribe,
    listProfiles,
    getServerProfilesSnapshot,
  );
}

export function useActiveProfile(): Profile | null {
  return useSyncExternalStore(
    subscribe,
    getActiveProfile,
    getServerActiveProfileSnapshot,
  );
}

export function useEntries(profileId: string): FoodEntry[] {
  const getSnapshot = useMemo(() => () => listEntries(profileId), [profileId]);
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerEntriesSnapshot,
  );
}

const getServerLanguageSnapshot = (): Language => DEFAULT_LANGUAGE;

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage, getServerLanguageSnapshot);
}

export function useGeminiApiKey(profileId: string): string | null {
  const getSnapshot = useMemo(() => () => getGeminiApiKey(profileId), [profileId]);
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerApiKeySnapshot,
  );
}

export function useGeminiQuotaDay(): string {
  const [day, setDay] = useState(() => geminiQuotaDayISO());
  useEffect(() => {
    const now = new Date();
    const delay = Math.max(1000, nextGeminiQuotaReset(now).getTime() - now.getTime() + 1000);
    const timeout = window.setTimeout(() => setDay(geminiQuotaDayISO()), Math.min(delay, 2_147_483_647));
    return () => window.clearTimeout(timeout);
  }, [day]);
  return day;
}

export function useGeminiDailyScanUsage(profileId: string, day = geminiQuotaDayISO()): GeminiDailyScanUsage {
  const getSnapshot = useMemo(() => () => getGeminiDailyScanUsage(profileId, day), [profileId, day]);
  const getServerSnapshot = useMemo(() => {
    const value = { day, counts: emptyGeminiScanCounts() };
    return () => value;
  }, [day]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useMeasurements(profileId: string): WeightMeasurement[] {
  const getSnapshot = useMemo(() => () => listMeasurements(profileId), [profileId]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerMeasurementsSnapshot);
}

export function useActivityCheckIns(profileId: string): ActivityCheckIn[] {
  const getSnapshot = useMemo(() => () => listActivityCheckIns(profileId), [profileId]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerActivityCheckInsSnapshot);
}

export function useWorkoutRecommendation(profileId: string, day: string): SavedWorkoutRecommendation | null {
  const getSnapshot = useMemo(() => () => getWorkoutRecommendation(profileId, day), [profileId, day]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerWorkoutRecommendationSnapshot);
}

export function useRecipeRecommendation(profileId: string, day: string): SavedRecipeRecommendation | null {
  const getSnapshot = useMemo(() => () => getRecipeRecommendation(profileId, day), [profileId, day]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerRecipeRecommendationSnapshot);
}

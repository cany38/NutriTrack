import { describe, expect, it } from "vitest";
import { buildHealthReportMarkdown } from "./report";
import type { ActivityCheckIn, FoodEntry, Profile, WeightMeasurement } from "./storage";

function profileFixture(): Profile {
  return {
    id: "p1",
    name: "Hidden Name",
    createdAt: "2026-08-01T00:00:00.000Z",
    metrics: { weightKg: 80, heightCm: 180, ageYears: 30, sex: "male", activityLevel: "moderate", bodyFatPercent: 18 },
    goal: "lose",
    targetWeightKg: 74,
    targetBodyFatPercent: 14,
    targetCalories: 2200,
    dietAggressiveness: "moderate",
    activityPlan: { stepGoal: 9000, stepGoalCustomized: true, workoutDays: [1, 3, 5], workoutMinutes: 45, workoutIntensity: "moderate" },
    calorieCarryover: { forDay: "2026-08-22", adjustmentKcal: -120 },
  };
}

function entriesFixture(): FoodEntry[] {
  return [
    {
      id: "e1",
      profileId: "p1",
      createdAt: "2026-08-20T12:00:00.000Z",
      day: "2026-08-20",
      mealName: "Grilled Chicken",
      notes: "Light lunch",
      imageId: "should-not-appear",
      imageUrl: "data:image/png;base64,xxx",
      items: [{ name: "Chicken", quantity: "200 g", calories: 350, proteinG: 40, carbsG: 2, fatG: 12, confidence: "high" }],
      totalCalories: 350,
      totalProteinG: 40,
      totalCarbsG: 2,
      totalFatG: 12,
      modelUsed: "gemini-3-flash",
    },
  ];
}

describe("buildHealthReportMarkdown", () => {
  it("anonim tutar ve hassas alanları dışarı aktarmaz", () => {
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [{ profileId: "p1", date: "2026-08-19", weightKg: 80, bodyFatPercent: 18 }],
      entries: entriesFixture(),
      activityCheckIns: [],
      todayISO: "2026-08-22",
    });
    expect(markdown).not.toContain("Hidden Name");
    expect(markdown).not.toContain("p1");
    expect(markdown).not.toContain("should-not-appear");
    expect(markdown).not.toContain("data:image");
    expect(markdown).toContain("Grilled Chicken");
    expect(markdown).toContain("Yapay Zeka");
  });

  it("tüm geçmiş günleri içerir", () => {
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [
        { profileId: "p1", date: "2026-08-10", weightKg: 81 },
        { profileId: "p1", date: "2026-08-20", weightKg: 80 },
      ],
      entries: [
        ...entriesFixture(),
        {
          id: "e2",
          profileId: "p1",
          createdAt: "2026-08-10T12:00:00.000Z",
          day: "2026-08-10",
          mealName: "Oats",
          items: [{ name: "Oats", quantity: "60 g", calories: 220, proteinG: 7, carbsG: 38, fatG: 4, confidence: "medium" }],
          totalCalories: 220,
          totalProteinG: 7,
          totalCarbsG: 38,
          totalFatG: 4,
        },
      ],
      activityCheckIns: [],
      todayISO: "2026-08-22",
    });
    expect(markdown).toContain("2026-08-10");
    expect(markdown).toContain("2026-08-20");
    expect(markdown).toContain("Oats");
  });

  it("aktivite kayıtlarını ve dengeyi kapsar", () => {
    const check: ActivityCheckIn = {
      profileId: "p1",
      day: "2026-08-20",
      steps: 4000,
      workoutStatus: "missed",
      caffeineMg: 120,
      lastCaffeineTime: "15:00",
      updatedAt: "2026-08-20T15:00:00.000Z",
    };
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [],
      entries: [],
      activityCheckIns: [check],
      todayISO: "2026-08-22",
    });
    expect(markdown).toContain("Aktivite");
    expect(markdown).toContain("4.000");
    expect(markdown).toContain("missed");
  });

  it("boş veri için okunabilir metin üretir", () => {
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [] as WeightMeasurement[],
      entries: [] as FoodEntry[],
      activityCheckIns: [] as ActivityCheckIn[],
      todayISO: "2026-08-22",
    });
    expect(markdown).toContain("Henüz kilo ölçümü");
    expect(markdown).toContain("Henüz öğün kaydı");
  });

  it("kayıtlı ondalık gürültüsünü toplamlarda ve kalemlerde yuvarlar", () => {
    const noisy: FoodEntry = {
      id: "e3",
      profileId: "p1",
      createdAt: "2026-08-21T12:00:00.000Z",
      day: "2026-08-21",
      mealName: "Snack",
      items: [{ name: "Nuts", quantity: "30 g", calories: 180.4, proteinG: 5.1, carbsG: 0.30000000000000004, fatG: 14.399999999999999, confidence: "high" }],
      totalCalories: 180.4,
      totalProteinG: 5.1,
      totalCarbsG: 0.30000000000000004,
      totalFatG: 14.399999999999999,
    };
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [],
      entries: [noisy, { ...noisy, id: "e4" }],
      activityCheckIns: [],
      todayISO: "2026-08-22",
    });
    expect(markdown).not.toMatch(/\d\.\d{4,}/);
    expect(markdown).toContain("| 2026-08-21 | 2 | 361 kcal | 10.2 g | 0.6 g | 28.8 g |");
    expect(markdown).toContain("Toplam: 180 kcal, Protein 5.1 g, Karbonhidrat 0.3 g, Yağ 14.4 g");
  });

  it("kilo bölümünde plan bölümüyle aynı haftalık hızı yazar", () => {
    const base = profileFixture();
    const profile: Profile = {
      ...base,
      targetCalories: undefined,
      dietAggressiveness: "extreme",
      metrics: { ...base.metrics, weightKg: 97.4, bodyFatPercent: 28.5 },
    };
    const markdown = buildHealthReportMarkdown({
      profile,
      measurements: [
        { profileId: "p1", date: "2026-08-19", weightKg: 97.6, bodyFatPercent: 28.5 },
        { profileId: "p1", date: "2026-08-21", weightKg: 97.4, bodyFatPercent: 28.5 },
      ],
      entries: [],
      activityCheckIns: [],
      todayISO: "2026-08-22",
    });
    const planned = markdown.match(/\| Haftalık planlanan değişim \| ([\d.]+) kg \|/)?.[1];
    expect(planned).toBe("0.97");
    expect(markdown).toContain(`Planlanan haftalık hız ${planned} kg.`);
  });

  it("kalori devrinin hangi günden geldiğini yazar", () => {
    const profile: Profile = {
      ...profileFixture(),
      calorieCarryover: undefined,
      calorieCarryovers: [
        { forDay: "2026-08-22", adjustmentKcal: -300, sourceDay: "2026-08-20" },
        { forDay: "2026-08-22", adjustmentKcal: -150, sourceDay: "2026-08-21" },
      ],
    };
    const markdown = buildHealthReportMarkdown({ profile, measurements: [], entries: [], activityCheckIns: [], todayISO: "2026-08-22" });
    expect(markdown).toContain("**Kalori devri**: 2026-08-20 kaynaklı, 2026-08-22 için -300 kcal");
    expect(markdown).toContain("**Kalori devri**: 2026-08-21 kaynaklı, 2026-08-22 için -150 kcal");
  });

  it("her günü o günün kendi hedefine göre değerlendirir", () => {
    const locked: FoodEntry = {
      ...entriesFixture()[0],
      id: "e5",
      day: "2026-08-21",
      totalCalories: 2000,
      baseTargetKcal: 1800,
    };
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [],
      entries: [...entriesFixture(), locked],
      activityCheckIns: [],
      todayISO: "2026-08-22",
    });
    // No snapshot on 08-20, so the profile's manual 2200 kcal target applies.
    expect(markdown).toContain("| 2026-08-20 | 1 | 350 kcal | 40 g | 2 g | 12 g | -1850 kcal altı |");
    expect(markdown).toContain("| 2026-08-21 | 1 | 2000 kcal | 40 g | 2 g | 12 g | +200 kcal üstü |");
  });

  it("supports an English report without leaking personal fields", () => {
    const markdown = buildHealthReportMarkdown({
      profile: profileFixture(),
      measurements: [{ profileId: "p1", date: "2026-08-19", weightKg: 80, bodyFatPercent: 18 }],
      entries: entriesFixture(),
      activityCheckIns: [],
      todayISO: "2026-08-22",
      locale: "en",
    });
    expect(markdown).toContain("# NutriTrack Health Report");
    expect(markdown).toContain("Grilled Chicken");
    expect(markdown).not.toContain("Hidden Name");
    expect(markdown).not.toContain("should-not-appear");
  });
});

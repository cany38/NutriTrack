import type { ActivityCheckIn, FoodEntry, Profile, WeightMeasurement } from "./storage";
import { bmr, tdee } from "./storage";
import { calculateAdaptivePlan, profileWithLatestMeasurement } from "./adaptive";
import { calculateWeightTrend } from "./tracking";
import { activityPlanForLevel, calculateActivityBalance, foodCaffeineMgForDay } from "./activity";
import { formatGrams, formatKcal } from "./format";

export type ReportLocale = "tr" | "en";

export interface ReportInput {
  profile: Profile;
  measurements: WeightMeasurement[];
  entries: FoodEntry[];
  activityCheckIns: ActivityCheckIn[];
  todayISO?: string;
  locale?: ReportLocale;
}

function todayString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
}

function fmtNumber(value: number, digits = 1): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function safeDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : value.slice(0, 10);
}

export function buildReportFileName(today = todayString(), locale: ReportLocale = "tr"): string {
  return locale === "en" ? `nutritrack-report-${today}.md` : `nutritrack-rapor-${today}.md`;
}

function caffeineCell(manualMg: number, foodMg: number, locale: ReportLocale = "tr"): string {
  if (foodMg <= 0) return `${manualMg} mg`;
  return locale === "en"
    ? `${manualMg + foodMg} mg (${manualMg} manual + ${foodMg} meals)`
    : `${manualMg + foodMg} mg (${manualMg} elle + ${foodMg} öğün)`;
}

export function buildHealthReportMarkdown(input: ReportInput): string {
  const locale: ReportLocale = input.locale ?? "tr";
  const en = locale === "en";
  const today = input.todayISO ?? todayString();
  const profile = input.profile;
  const measurements = [...input.measurements].sort((a, b) => a.date.localeCompare(b.date));
  const entries = [...input.entries].sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt));
  const checkIns = [...input.activityCheckIns].sort((a, b) => a.day.localeCompare(b.day));

  const effectiveProfile = profileWithLatestMeasurement(profile, measurements);
  const computedTdee = Math.round(tdee(effectiveProfile));
  const computedBmr = Math.round(bmr(effectiveProfile));
  const groupedByDay = new Map<string, FoodEntry[]>();
  for (const entry of entries) {
    const list = groupedByDay.get(entry.day) ?? [];
    list.push(entry);
    groupedByDay.set(entry.day, list);
  }
  const dailyKeys = [...groupedByDay.keys()].sort();
  const allDates = [...measurements.map((m) => m.date), ...entries.map((e) => e.day)].sort();
  const dateRange = allDates.length
    ? en
      ? `${allDates[0]} to ${allDates[allDates.length - 1]}`
      : `${allDates[0]} ile ${allDates[allDates.length - 1]} arası`
    : en
      ? "no records yet"
      : "henüz kayıt yok";
  const groupedCalories = new Map<string, number>();
  for (const [day, list] of groupedByDay) {
    groupedCalories.set(day, list.reduce((sum, item) => sum + item.totalCalories, 0));
  }
  const dailyIntakes = [...groupedCalories.entries()].map(([day, calories]) => ({ day, calories }));
  const adaptive = calculateAdaptivePlan({
    profile: effectiveProfile,
    formulaTdee: computedTdee,
    measurements,
    dailyIntakes,
    goal: profile.goal ?? "maintain",
    aggressiveness: profile.dietAggressiveness ?? "moderate",
    activeDietBreak: profile.dietBreak,
    today,
  });
  const trend = calculateWeightTrend(measurements);
  const latestMeasurement = measurements.length ? measurements[measurements.length - 1] : null;
  const firstMeasurement = measurements.length ? measurements[0] : null;
  const totalCaloriesAllTime = entries.reduce((sum, item) => sum + item.totalCalories, 0);
  const totalMeals = entries.length;
  const avgDailyCalories = dailyKeys.length ? Math.round(totalCaloriesAllTime / dailyKeys.length) : 0;
  const planGoal = profile.goal ?? "maintain";
  const planAggr = profile.dietAggressiveness ?? "moderate";
  const basePlan = activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan);
  // A finished day is judged against the target it carried, the same snapshot the
  // penalty engine reads, so a later target change does not rewrite old days.
  const currentTarget = profile.targetCalories ?? adaptive.targetCalories;
  const targetForDay = (list: FoodEntry[]) => {
    const locked = list.reduce((max, item) => (item.baseTargetKcal && item.baseTargetKcal > 0 ? Math.max(max, item.baseTargetKcal) : max), 0);
    return locked > 0 ? locked : currentTarget;
  };

  if (en) {
    const out: string[] = [];
    out.push("# NutriTrack Health Report");
    out.push("");
    out.push("> You can paste this file straight into an AI assistant for review. Send the prompt and the data together.");
    out.push("");
    out.push("## Analysis Instructions");
    out.push("");
    out.push("Review the health data below as a nutrition and lifestyle assistant.");
    out.push("Give a clear summary under these headings:");
    out.push("1. Overall status");
    out.push("2. Nutrition pattern and macro balance");
    out.push("3. Weight and body fat trend");
    out.push("4. Activity and daily movement adherence");
    out.push("5. Risks and points to watch");
    out.push("6. Practical suggestions for the next 14 days");
    out.push("");
    out.push("Do not make medical diagnoses. Base every observation and suggestion on the numbers below.");
    out.push("Assume you have no extra context beyond this text and no meal photos.");
    out.push("Keep any tables short and easy to read.");
    out.push("");
    out.push("---");
    out.push("");
    out.push("## Report Info");
    out.push("");
    out.push(`- Report date: ${today}`);
    out.push(`- Date range: ${escapeCell(dateRange)}`);
    out.push("- Scope: Full history across every recorded day");
    out.push("- Privacy: Profile name, technical IDs, photos and Gemini key are removed");
    out.push("- Source: Local app data, numbers and text only");
    out.push("");
    out.push("## Profile and Goals");
    out.push("");
    out.push("| Field | Value |");
    out.push("| --- | --- |");
    out.push(`| Goal | ${escapeCell(planGoal)} |`);
    out.push(`| Diet pace | ${escapeCell(planAggr)} |`);
    out.push(`| Activity level | ${escapeCell(profile.metrics.activityLevel)} |`);
    out.push(`| Age | ${escapeCell(String(profile.metrics.ageYears))} |`);
    out.push(`| Biological sex | ${escapeCell(profile.metrics.sex)} |`);
    out.push(`| Height | ${escapeCell(String(profile.metrics.heightCm))} cm |`);
    out.push(`| Current weight | ${escapeCell(fmtNumber(effectiveProfile.metrics.weightKg, 1))} kg |`);
    out.push(`| Body fat | ${escapeCell(effectiveProfile.metrics.bodyFatPercent !== undefined ? `${fmtNumber(effectiveProfile.metrics.bodyFatPercent, 1)} %` : "not set")} |`);
    out.push(`| Target weight | ${escapeCell(profile.targetWeightKg !== undefined ? `${fmtNumber(profile.targetWeightKg, 1)} kg` : "not set")} |`);
    out.push(`| Target body fat | ${escapeCell(profile.targetBodyFatPercent !== undefined ? `${fmtNumber(profile.targetBodyFatPercent, 1)} %` : "not set")} |`);
    out.push(`| Calorie target | ${escapeCell(profile.targetCalories !== undefined ? `${profile.targetCalories} kcal` : `calculated ${adaptive.targetCalories} kcal`)} |`);
    out.push("");
    out.push("> Note: Name and profile ID are omitted to keep the report anonymous. Age, sex, height and weight stay for calorie and macro context.");
    out.push("");
    out.push("## Calculated Plan");
    out.push("");
    out.push("| Field | Value |");
    out.push("| --- | --- |");
    out.push(`| BMR | ${computedBmr} kcal |`);
    out.push(`| Formula TDEE | ${computedTdee} kcal |`);
    out.push(`| Adaptive TDEE | ${adaptive.estimatedTdee} kcal |`);
    out.push(`| Confidence | ${escapeCell(adaptive.tdeeConfidence)} |`);
    out.push(`| Regular target | ${adaptive.regularTargetCalories} kcal |`);
    out.push(`| Active target | ${adaptive.targetCalories} kcal |`);
    out.push(`| Planned weekly change | ${fmtNumber(adaptive.plannedWeeklyRateKg, 2)} kg |`);
    out.push(`| Rate (% body weight) | ${fmtNumber(adaptive.ratePercentBodyWeight, 2)} % |`);
    out.push(`| Muscle loss risk | ${escapeCell(adaptive.muscleLossRisk)} |`);
    out.push(`| Consecutive deficit weeks | ${adaptive.deficitTaper.weeksInDeficit} |`);
    out.push(`| Deficit easing | ${adaptive.deficitTaper.addedBackKcal > 0 ? `${adaptive.deficitTaper.addedBackKcal} kcal above opening target` : "not started"}${adaptive.deficitTaper.atFloor ? ", at floor" : `, next week +${adaptive.deficitTaper.nextIncreaseKcal} kcal`} |`);
    out.push(`| Target macros | Protein ${adaptive.targetMacros.proteinG} g, Carbs ${adaptive.targetMacros.carbsG} g, Fat ${adaptive.targetMacros.fatG} g |`);
    out.push(`| Diet break | ${adaptive.onDietBreak ? "active" : adaptive.dietBreakSuggested ? "suggested" : "none"} |`);
    out.push("");
    if (adaptive.warnings.length) {
      out.push("**Plan warnings**");
      out.push("");
      for (const warning of adaptive.warnings) out.push(`- ${escapeCell(warning)}`);
      out.push("");
    }
    if (profile.dietBreak) {
      out.push(`**Diet break**: ${safeDate(profile.dietBreak.startDay)} to ${safeDate(profile.dietBreak.endDay)}`);
      out.push("");
    }
    const calorieCarryLineEn = (carry: { forDay: string; adjustmentKcal: number; sourceDay?: string }) =>
      `**Calorie carryover**: ${carry.sourceDay ? `from ${safeDate(carry.sourceDay)}, ` : ""}${carry.adjustmentKcal} kcal for ${safeDate(carry.forDay)}`;
    if (profile.calorieCarryovers && profile.calorieCarryovers.length > 0) {
      const sorted = [...profile.calorieCarryovers].sort((a, b) =>
        a.forDay.localeCompare(b.forDay) || (a.sourceDay ?? "").localeCompare(b.sourceDay ?? ""));
      for (const carry of sorted) out.push(calorieCarryLineEn(carry));
      out.push("");
    } else if (profile.calorieCarryover) {
      out.push(calorieCarryLineEn(profile.calorieCarryover));
      out.push("");
    }
    if (profile.activityCarryovers && profile.activityCarryovers.length > 0) {
      for (const carry of [...profile.activityCarryovers].sort((a, b) => a.forDay.localeCompare(b.forDay))) {
        out.push(`**Activity carryover**: from ${safeDate(carry.sourceDay)}, ${carry.adjustmentKcal} kcal for ${safeDate(carry.forDay)}, reason ${escapeCell(carry.reason)}`);
      }
      out.push("");
    } else if (profile.activityCarryover) {
      out.push(`**Activity carryover**: from ${safeDate(profile.activityCarryover.sourceDay)}, ${profile.activityCarryover.adjustmentKcal} kcal for ${safeDate(profile.activityCarryover.forDay)}, reason ${escapeCell(profile.activityCarryover.reason)}`);
      out.push("");
    }
    if (profile.activityStepCarryover) {
      out.push(`**Step carryover**: from ${safeDate(profile.activityStepCarryover.sourceDay)}, ${profile.activityStepCarryover.adjustmentSteps} steps for ${safeDate(profile.activityStepCarryover.forDay)}`);
      out.push("");
    }
    out.push(`**Daily routine**: ${basePlan.stepGoal.toLocaleString("en-US")} step goal, ${basePlan.workoutDays.length} workouts a week, ${basePlan.workoutMinutes} minutes, intensity ${escapeCell(basePlan.workoutIntensity)}`);
    out.push("");

    out.push("## Weight Measurements");
    out.push("");
    if (measurements.length === 0) {
      out.push("No weight measurements recorded yet.");
      out.push("");
    } else {
      out.push(`Total ${measurements.length} measurements.`);
      if (firstMeasurement && latestMeasurement && measurements.length >= 2) {
        const diff = latestMeasurement.weightKg - firstMeasurement.weightKg;
        out.push(`First measurement on ${safeDate(firstMeasurement.date)} at ${fmtNumber(firstMeasurement.weightKg, 1)} kg, latest on ${safeDate(latestMeasurement.date)} at ${fmtNumber(latestMeasurement.weightKg, 1)} kg. Total change ${diff > 0 ? "+" : ""}${fmtNumber(diff, 1)} kg.`);
      }
      if (trend !== null) out.push(`Measured weekly trend is about ${fmtNumber(trend, 2)} kg.`);
      const plannedRate = adaptive.plannedWeeklyRateKg;
      if (plannedRate > 0) out.push(`Planned weekly pace is ${fmtNumber(plannedRate, 2)} kg.`);
      out.push("");
      out.push("| Date | Weight | Body fat |");
      out.push("| --- | --- | --- |");
      for (const m of measurements) {
        out.push(`| ${safeDate(m.date)} | ${fmtNumber(m.weightKg, 1)} kg | ${m.bodyFatPercent !== undefined ? `${fmtNumber(m.bodyFatPercent, 1)} %` : "none"} |`);
      }
      out.push("");
    }

    out.push("## Daily Nutrition Summary");
    out.push("");
    if (dailyKeys.length === 0) {
      out.push("No meals recorded yet.");
      out.push("");
    } else {
      out.push(`Total ${totalMeals} meals across ${dailyKeys.length} days. Daily average is about ${avgDailyCalories} kcal.`);
      out.push("");
      out.push("| Day | Meals | Calories | Protein | Carbs | Fat | Versus target |");
      out.push("| --- | --- | --- | --- | --- | --- | --- |");
      for (const day of dailyKeys) {
        const list = groupedByDay.get(day) ?? [];
        const cals = list.reduce((sum, item) => sum + item.totalCalories, 0);
        const protein = list.reduce((sum, item) => sum + item.totalProteinG, 0);
        const carbs = list.reduce((sum, item) => sum + item.totalCarbsG, 0);
        const fat = list.reduce((sum, item) => sum + item.totalFatG, 0);
        const diff = Math.round(cals - targetForDay(list));
        const status = diff === 0 ? "on target" : diff > 0 ? `+${diff} kcal over` : `${diff} kcal under`;
        out.push(`| ${safeDate(day)} | ${list.length} | ${formatKcal(cals)} kcal | ${formatGrams(protein)} g | ${formatGrams(carbs)} g | ${formatGrams(fat)} g | ${escapeCell(status)} |`);
      }
      out.push("");
    }

    out.push("## Meal Details");
    out.push("");
    if (entries.length === 0) {
      out.push("No detailed meal records.");
      out.push("");
    } else {
      out.push("Meals are listed by day with totals and detected items. Photos and internal IDs are omitted.");
      out.push("");
      for (const day of dailyKeys) {
        const list = groupedByDay.get(day) ?? [];
        out.push(`### ${safeDate(day)}`);
        out.push("");
        for (const entry of list) {
          out.push(`**${escapeCell(entry.mealName)}**`);
          if (entry.notes) out.push(`Note: ${escapeCell(entry.notes)}`);
          out.push(`Total: ${formatKcal(entry.totalCalories)} kcal, Protein ${formatGrams(entry.totalProteinG)} g, Carbs ${formatGrams(entry.totalCarbsG)} g, Fat ${formatGrams(entry.totalFatG)} g`);
          if (entry.modelUsed) out.push(`Model: ${escapeCell(entry.modelUsed)}`);
          if (entry.items.length) {
            out.push("");
            out.push("| Item | Quantity | Calories | Protein | Carbs | Fat | Confidence |");
            out.push("| --- | --- | --- | --- | --- | --- | --- |");
            for (const item of entry.items) {
              out.push(`| ${escapeCell(item.name)} | ${escapeCell(item.quantity)} | ${formatKcal(item.calories)} kcal | ${formatGrams(item.proteinG)} g | ${formatGrams(item.carbsG)} g | ${formatGrams(item.fatG)} g | ${escapeCell(item.confidence)} |`);
            }
          }
          out.push("");
        }
      }
    }

    out.push("## Activity Logs");
    out.push("");
    if (checkIns.length === 0) {
      out.push("No daily activity logs recorded yet.");
      out.push("");
    } else {
      out.push(`Total ${checkIns.length} daily activity logs. Step and workout balance is summarized per day. Caffeine totals combine manual entries with caffeine estimated from logged meals.`);
      out.push("");
      out.push("| Day | Steps | Workout | Caffeine | Last caffeine | Balance |");
      out.push("| --- | --- | --- | --- | --- | --- |");
      for (const check of checkIns) {
        const balance = calculateActivityBalance({ checkIn: check, plan: basePlan, weightKg: effectiveProfile.metrics.weightKg });
        const balanceText = balance.adjustmentKcal === 0 ? "balanced" : `${balance.adjustmentKcal > 0 ? "+" : ""}${balance.adjustmentKcal} kcal`;
        out.push(`| ${safeDate(check.day)} | ${check.steps !== undefined ? `${check.steps.toLocaleString("en-US")} steps` : "not logged"} | ${check.workoutStatus ? escapeCell(check.workoutStatus) : "not logged"} | ${caffeineCell(check.caffeineMg, foodCaffeineMgForDay(entries, check.day), "en")} | ${check.lastCaffeineTime ? escapeCell(check.lastCaffeineTime) : "none"} | ${escapeCell(balanceText)} |`);
      }
      out.push("");
    }

    out.push("## Extra Context");
    out.push("");
    out.push("- Generated locally from data on this device.");
    out.push("- Photos, profile name, internal IDs and Gemini API key are omitted.");
    out.push("- AI meal calories and macros are estimates, not lab measurements.");
    out.push("- Weight trend requires at least two measurements.");
    out.push("");
    out.push("---");
    out.push("");
    out.push("Optional extra question to include:");
    out.push('"Point out inconsistencies, missing days and practical areas to improve."');
    out.push("");
    return out.join("\n");
  }

  const out: string[] = [];

  out.push(`# NutriTrack Sağlık Raporu`);
  out.push(``);
  out.push(`> Bu dosya doğrudan bir yapay zekaya yapıştırılarak analiz ettirilebilir. Aşağıdaki talimatı ve veriyi birlikte gönderin.`);
  out.push(``);
  out.push(`## Yapay Zeka İçin Analiz Talimatı`);
  out.push(``);
  out.push(`Aşağıdaki sağlık verisini bir beslenme ve yaşam tarzı asistanı gibi değerlendir.`);
  out.push(`Lütfen şu başlıklar altında Türkçe ve net bir analiz üret:`);
  out.push(`1. Genel durum özeti`);
  out.push(`2. Beslenme düzeni ve makro dengesi`);
  out.push(`3. Kilo ve vücut yağ eğilimi`);
  out.push(`4. Aktivite ve günlük hareket uyumu`);
  out.push(`5. Riskler ve dikkat edilmesi gereken noktalar`);
  out.push(`6. Önümüzdeki 14 gün için pratik öneriler`);
  out.push(``);
  out.push(`Varsayılan olarak tıbbi teşhis koyma, yalnızca veriye dayalı gözlem ve öneri üret.`);
  out.push(`Görsel içermeyen bu metin dışında ek bağlamın olmadığını varsay.`);
  out.push(`Yanıtında tablo gerekiyorsa kısa ve okunabilir tut.`);
  out.push(``);
  out.push(`---`);
  out.push(``);
  out.push(`## Rapor Bilgisi`);
  out.push(``);
  out.push(`- Rapor tarihi: ${today}`);
  out.push(`- Veri aralığı: ${escapeCell(dateRange)}`);
  out.push(`- Kapsam: Tüm geçmiş, profilde kayıtlı her gün dahil`);
  out.push(`- Gizlilik: Profil adı, teknik kimlikler, görseller ve Gemini anahtarı rapordan çıkarılmıştır`);
  out.push(`- Kaynak: Yerel uygulama verisi, görsel dosyaları hariç yalnızca sayısal ve metinsel kayıtlar`);
  out.push(``);
  out.push(`## Profil ve Hedefler`);
  out.push(``);
  out.push(`| Alan | Değer |`);
  out.push(`| --- | --- |`);
  out.push(`| Hedef | ${escapeCell(planGoal)} |`);
  out.push(`| Plan hızı | ${escapeCell(planAggr)} |`);
  out.push(`| Aktivite düzeyi | ${escapeCell(profile.metrics.activityLevel)} |`);
  out.push(`| Yaş | ${escapeCell(String(profile.metrics.ageYears))} |`);
  out.push(`| Biyolojik cinsiyet | ${escapeCell(profile.metrics.sex)} |`);
  out.push(`| Boy | ${escapeCell(String(profile.metrics.heightCm))} cm |`);
  out.push(`| Güncel kilo | ${escapeCell(fmtNumber(effectiveProfile.metrics.weightKg, 1))} kg |`);
  out.push(`| Vücut yağ oranı | ${escapeCell(effectiveProfile.metrics.bodyFatPercent !== undefined ? `${fmtNumber(effectiveProfile.metrics.bodyFatPercent, 1)} %` : "belirtilmedi")} |`);
  out.push(`| Hedef kilo | ${escapeCell(profile.targetWeightKg !== undefined ? `${fmtNumber(profile.targetWeightKg, 1)} kg` : "belirlenmedi")} |`);
  out.push(`| Hedef vücut yağ oranı | ${escapeCell(profile.targetBodyFatPercent !== undefined ? `${fmtNumber(profile.targetBodyFatPercent, 1)} %` : "belirlenmedi")} |`);
  out.push(`| Hedef kalori | ${escapeCell(profile.targetCalories !== undefined ? `${profile.targetCalories} kcal` : `hesaplanan ${adaptive.targetCalories} kcal`)} |`);
  out.push(``);
  out.push(`> Not: İsim ve profil kimliği analiz kalitesini artırmadığı için anonim tutulmuştur. Yaş, cinsiyet, boy, kilo gibi fizyolojik veriler yalnızca kalori ve makro hesaplarının bağlamı için korunmuştur.`);
  out.push(``);
  out.push(`## Hesaplanan Plan`);
  out.push(``);
  out.push(`| Alan | Değer |`);
  out.push(`| --- | --- |`);
  out.push(`| Bazal metabolizma hızı | ${computedBmr} kcal |`);
  out.push(`| Tahmini günlük harcama | ${computedTdee} kcal |`);
  out.push(`| Uyarlanmış günlük harcama | ${adaptive.estimatedTdee} kcal |`);
  out.push(`| Güven düzeyi | ${escapeCell(adaptive.tdeeConfidence)} |`);
  out.push(`| Düzenli hedef kalori | ${adaptive.regularTargetCalories} kcal |`);
  out.push(`| Aktif hedef kalori | ${adaptive.targetCalories} kcal |`);
  out.push(`| Haftalık planlanan değişim | ${fmtNumber(adaptive.plannedWeeklyRateKg, 2)} kg |`);
  out.push(`| Vücut ağırlığına oranı | ${fmtNumber(adaptive.ratePercentBodyWeight, 2)} % |`);
  out.push(`| Kas kaybı riski | ${escapeCell(adaptive.muscleLossRisk)} |`);
  out.push(`| Kesintisiz açık haftası | ${adaptive.deficitTaper.weeksInDeficit} |`);
  out.push(`| Açığın gevşetilmesi | ${adaptive.deficitTaper.addedBackKcal > 0 ? `başlangıç hedefinin ${adaptive.deficitTaper.addedBackKcal} kcal üzerinde` : "henüz başlamadı"}${adaptive.deficitTaper.atFloor ? ", tabana ulaşıldı" : `, gelecek hafta +${adaptive.deficitTaper.nextIncreaseKcal} kcal`} |`);
  out.push(`| Hedef makro | Protein ${adaptive.targetMacros.proteinG} g, Karbonhidrat ${adaptive.targetMacros.carbsG} g, Yağ ${adaptive.targetMacros.fatG} g |`);
  out.push(`| Diyet arası durumu | ${adaptive.onDietBreak ? "aktif" : adaptive.dietBreakSuggested ? "öneriliyor" : "yok"} |`);
  out.push(``);
  if (adaptive.warnings.length) {
    out.push(`**Plan uyarıları**`);
    out.push(``);
    for (const warning of adaptive.warnings) out.push(`- ${escapeCell(warning)}`);
    out.push(``);
  }
  if (profile.dietBreak) {
    out.push(`**Diyet arası**: ${safeDate(profile.dietBreak.startDay)} ile ${safeDate(profile.dietBreak.endDay)} arası`);
    out.push(``);
  }
  // One day can carry debt from several source days, so without the source the
  // lines read as duplicates.
  const calorieCarryLine = (carry: { forDay: string; adjustmentKcal: number; sourceDay?: string }) =>
    `**Kalori devri**: ${carry.sourceDay ? `${safeDate(carry.sourceDay)} kaynaklı, ` : ""}${safeDate(carry.forDay)} için ${carry.adjustmentKcal} kcal`;
  if (profile.calorieCarryovers && profile.calorieCarryovers.length > 0) {
    const sorted = [...profile.calorieCarryovers].sort((a, b) =>
      a.forDay.localeCompare(b.forDay) || (a.sourceDay ?? "").localeCompare(b.sourceDay ?? ""));
    for (const carry of sorted) out.push(calorieCarryLine(carry));
    out.push(``);
  } else if (profile.calorieCarryover) {
    out.push(calorieCarryLine(profile.calorieCarryover));
    out.push(``);
  }
  if (profile.activityCarryovers && profile.activityCarryovers.length > 0) {
    for (const carry of [...profile.activityCarryovers].sort((a, b) => a.forDay.localeCompare(b.forDay))) {
      out.push(`**Aktivite kalorisi devri**: ${safeDate(carry.sourceDay)} kaynaklı, ${safeDate(carry.forDay)} için ${carry.adjustmentKcal} kcal, neden ${escapeCell(carry.reason)}`);
    }
    out.push(``);
  } else if (profile.activityCarryover) {
    out.push(`**Aktivite kalorisi devri**: ${safeDate(profile.activityCarryover.sourceDay)} kaynaklı, ${safeDate(profile.activityCarryover.forDay)} için ${profile.activityCarryover.adjustmentKcal} kcal, neden ${escapeCell(profile.activityCarryover.reason)}`);
    out.push(``);
  }
  if (profile.activityStepCarryover) {
    out.push(`**Adım devri**: ${safeDate(profile.activityStepCarryover.sourceDay)} kaynaklı, ${safeDate(profile.activityStepCarryover.forDay)} için ${profile.activityStepCarryover.adjustmentSteps} adım`);
    out.push(``);
  }
  out.push(`**Günlük rutin**: ${basePlan.stepGoal.toLocaleString("tr-TR")} adım hedefi, haftada ${basePlan.workoutDays.length} antrenman günü, ${basePlan.workoutMinutes} dakika, yoğunluk ${escapeCell(basePlan.workoutIntensity)}`);
  out.push(``);

  out.push(`## Kilo Ölçümleri`);
  out.push(``);
  if (measurements.length === 0) {
    out.push(`Henüz kilo ölçümü kaydı bulunmuyor.`);
    out.push(``);
  } else {
    out.push(`Toplam ${measurements.length} ölçüm kaydı var.`);
    if (firstMeasurement && latestMeasurement && measurements.length >= 2) {
      const diff = latestMeasurement.weightKg - firstMeasurement.weightKg;
      out.push(`İlk ölçüm ${safeDate(firstMeasurement.date)} tarihinde ${fmtNumber(firstMeasurement.weightKg, 1)} kg, son ölçüm ${safeDate(latestMeasurement.date)} tarihinde ${fmtNumber(latestMeasurement.weightKg, 1)} kg. Toplam değişim ${diff > 0 ? "+" : ""}${fmtNumber(diff, 1)} kg.`);
    }
    if (trend !== null) out.push(`Haftalık eğilim yaklaşık ${fmtNumber(trend, 2)} kg.`);
    // The plan caps the requested pace, so the raw preset would contradict the plan table.
    const plannedRate = adaptive.plannedWeeklyRateKg;
    if (plannedRate > 0) out.push(`Planlanan haftalık hız ${fmtNumber(plannedRate, 2)} kg.`);
    out.push(``);
    out.push(`| Tarih | Kilo | Vücut yağ oranı |`);
    out.push(`| --- | --- | --- |`);
    for (const m of measurements) {
      out.push(`| ${safeDate(m.date)} | ${fmtNumber(m.weightKg, 1)} kg | ${m.bodyFatPercent !== undefined ? `${fmtNumber(m.bodyFatPercent, 1)} %` : "yok"} |`);
    }
    out.push(``);
  }

  out.push(`## Günlük Beslenme Özeti`);
  out.push(``);
  if (dailyKeys.length === 0) {
    out.push(`Henüz öğün kaydı bulunmuyor.`);
    out.push(``);
  } else {
    out.push(`Toplam ${totalMeals} öğün, ${dailyKeys.length} farklı günde kaydedilmiş. Günlük ortalama yaklaşık ${avgDailyCalories} kcal.`);
    out.push(``);
    out.push(`| Gün | Öğün sayısı | Kalori | Protein | Karbonhidrat | Yağ | Hedefe göre durum |`);
    out.push(`| --- | --- | --- | --- | --- | --- | --- |`);
    for (const day of dailyKeys) {
      const list = groupedByDay.get(day) ?? [];
      const cals = list.reduce((sum, item) => sum + item.totalCalories, 0);
      const protein = list.reduce((sum, item) => sum + item.totalProteinG, 0);
      const carbs = list.reduce((sum, item) => sum + item.totalCarbsG, 0);
      const fat = list.reduce((sum, item) => sum + item.totalFatG, 0);
      const diff = Math.round(cals - targetForDay(list));
      const status = diff === 0 ? "hedefte" : diff > 0 ? `+${diff} kcal üstü` : `${diff} kcal altı`;
      out.push(`| ${safeDate(day)} | ${list.length} | ${formatKcal(cals)} kcal | ${formatGrams(protein)} g | ${formatGrams(carbs)} g | ${formatGrams(fat)} g | ${escapeCell(status)} |`);
    }
    out.push(``);
  }

  out.push(`## Öğün Detayları`);
  out.push(``);
  if (entries.length === 0) {
    out.push(`Detaylı öğün kaydı bulunmuyor.`);
    out.push(``);
  } else {
    out.push(`Her öğün için tarih, öğün adı, toplam değerler ve içerik kalemleri listelenmiştir. Görseller ve teknik kimlikler özellikle çıkarılmıştır.`);
    out.push(``);
    for (const day of dailyKeys) {
      const list = groupedByDay.get(day) ?? [];
      out.push(`### ${safeDate(day)}`);
      out.push(``);
      for (const entry of list) {
        out.push(`**${escapeCell(entry.mealName)}**`);
        if (entry.notes) out.push(`Not: ${escapeCell(entry.notes)}`);
        out.push(`Toplam: ${formatKcal(entry.totalCalories)} kcal, Protein ${formatGrams(entry.totalProteinG)} g, Karbonhidrat ${formatGrams(entry.totalCarbsG)} g, Yağ ${formatGrams(entry.totalFatG)} g`);
        if (entry.modelUsed) out.push(`Model: ${escapeCell(entry.modelUsed)}`);
        if (entry.items.length) {
          out.push(``);
          out.push(`| Besin | Miktar | Kalori | Protein | Karbonhidrat | Yağ | Güven |`);
          out.push(`| --- | --- | --- | --- | --- | --- | --- |`);
          for (const item of entry.items) {
            out.push(`| ${escapeCell(item.name)} | ${escapeCell(item.quantity)} | ${formatKcal(item.calories)} kcal | ${formatGrams(item.proteinG)} g | ${formatGrams(item.carbsG)} g | ${formatGrams(item.fatG)} g | ${escapeCell(item.confidence)} |`);
          }
        }
        out.push(``);
      }
    }
  }

  out.push(`## Aktivite Kayıtları`);
  out.push(``);
  if (checkIns.length === 0) {
    out.push(`Henüz günlük aktivite kaydı bulunmuyor.`);
    out.push(``);
  } else {
    out.push(`Toplam ${checkIns.length} günlük aktivite kaydı var. Adım ve antrenman denge hesabı her gün için özetlenmiştir. Kafein yalnızca bilgilendirici bir sinyal olarak tutulur; elle girilen miktara kaydedilen öğünlerden gelen kafein tahmini de eklenir.`);
    out.push(``);
    out.push(`| Gün | Adım | Antrenman | Kafein | Son kafein | Denge |`);
    out.push(`| --- | --- | --- | --- | --- | --- |`);
    for (const check of checkIns) {
      const balance = calculateActivityBalance({ checkIn: check, plan: basePlan, weightKg: effectiveProfile.metrics.weightKg });
      const balanceText = balance.adjustmentKcal === 0 ? "dengede" : `${balance.adjustmentKcal > 0 ? "+" : ""}${balance.adjustmentKcal} kcal`;
      out.push(`| ${safeDate(check.day)} | ${check.steps !== undefined ? `${check.steps.toLocaleString("tr-TR")} adım` : "kayıt yok"} | ${check.workoutStatus ? escapeCell(check.workoutStatus) : "kayıt yok"} | ${caffeineCell(check.caffeineMg, foodCaffeineMgForDay(entries, check.day))} | ${check.lastCaffeineTime ? escapeCell(check.lastCaffeineTime) : "yok"} | ${escapeCell(balanceText)} |`);
    }
    out.push(``);
  }

  out.push(`## Ek Bağlam`);
  out.push(``);
  out.push(`- Bu rapor yalnızca yerel cihazda tutulan veriden üretilmiştir.`);
  out.push(`- Görseller, profil adı, kimlik numaraları ve Gemini anahtarı dışarı aktarılmaz.`);
  out.push(`- Her öğünün kalori ve makro tahmini yapay zeka modeli tarafından üretilmiş bir tahmindir, mutlak ölçüm değildir.`);
  out.push(`- Kilo eğilimi en az iki ölçüm olduğunda hesaplanır.`);
  out.push(``);
  out.push(`---`);
  out.push(``);
  out.push(`Bu dosyayı bir yapay zekaya gönderirken ek soru olarak şunu ekleyebilirsiniz:`);
  out.push(`"Verideki tutarsızlıkları, eksik günleri ve olası iyileştirme alanlarını da vurgula."`);
  out.push(``);

  return out.join("\n");
}

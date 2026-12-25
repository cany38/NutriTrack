import type { MessageKey } from "./en";

/**
 * Messages that reach the interface as English text from code that does not
 * know the interface language: the API routes, which also run inside the
 * WebView on the phone, and the sync and backup clients. The interface maps
 * them back to a key so they read in the chosen language; anything unknown is
 * shown as it came.
 */
const EXACT: Record<string, MessageKey> = {
  "Invalid Gemini API Key.": "server.invalidKey",
  "API key permission denied.": "server.permissionDenied",
  "Gemini rejected the request.": "server.rejected",
  "Gemini request failed.": "server.failed",
  "Gemini is unavailable right now. Please try again shortly.": "server.unavailable",
  "All available Gemini models are currently rate limited.": "server.rateLimited",
  "Daily request allowance is used for every Gemini model.": "server.allowanceUsed",
  "Gemini API key is required.": "server.keyRequired",
  "Invalid request data.": "server.invalidRequest",
  "Invalid JSON data.": "server.invalidJson",
  "Expected JSON data.": "server.invalidJson",
  "Invalid image data or file type.": "server.invalidImage",
  "Image data is empty.": "server.imageEmpty",
  "Image size exceeds the 8 MiB limit.": "server.imageTooLarge",
  "Add a food description or image.": "server.addFoodOrImage",
  "No food could be estimated from this input.": "server.noFood",
  "Gemini returned an incomplete estimate. Try again.": "server.incompleteEstimate",
  "Invalid key format.": "server.invalidKeyFormat",
  "API key verified successfully!": "server.verified",
  "API key is valid but rate limit quota has been reached.": "server.validRateLimited",
  "Verification failed.": "server.verificationFailed",
  "Gemini could not create this recipe.": "server.recipeFailed",
  "Gemini returned an incomplete recipe. Try generating it again.": "server.recipeIncomplete",
  "Gemini returned a recipe outside the selected calorie limit. Try generating it again.": "server.recipeOverLimit",
  "Invalid recipe request data.": "server.invalidRequest",
  "Check the remaining calorie amount.": "server.recipeRemaining",
  "No calories remain for this day.": "server.noCaloriesLeft",
  "Choose a calorie amount within today's remaining calories.": "server.recipeBudget",
  "Describe the recipe you would like.": "server.recipeDescribe",
  "Gemini could not create this workout.": "server.workoutFailed",
  "Gemini returned an incomplete workout. Try generating it again.": "server.workoutIncomplete",
  "Invalid workout request data.": "server.invalidRequest",
  "Check the workout preferences and profile details.": "server.workoutCheck",
  "Backups are only available to this computer.": "server.backupLocalOnly",
  "Could not write the backup to disk.": "server.backupWriteFailed",
  "The backup on disk holds different data.": "server.backupConflict",
  "Backup failed.": "server.backupFailed",
  "Invalid backup snapshot.": "server.backupInvalid",
  "Snapshot exceeds the 32 MiB limit.": "server.backupTooLarge",
  "This action is only allowed from this computer. Open the app from the window the launcher started.": "server.hostOnly",
  "This device has no server of its own. Paste the pairing line from the other device first.": "server.syncNoHub",
  "The other device did not answer. Check that it is on and on this network.": "server.syncNoAnswer",
  "The other device refused the token. Pair again.": "server.syncRefused",
  "That device has no sync service. Update it and try again.": "server.syncMissing",
  "Paste the pairing line the other device shows.": "server.syncPasteLine",
  "The pairing line has to be an http address on the local network.": "server.syncBadLine",
  "The pairing line carries no token. Copy it again from the other device.": "server.syncNoToken",
  "The pairing token is missing or wrong. Pair again from the other device.": "server.syncWrongToken",
  "This screen has no sync service. Pair with the other device, or turn on sharing in the sync panel.": "server.syncNoService",
  "The sync payload was not readable JSON.": "server.syncBadPayload",
  "The sync payload carried no records list.": "server.syncBadPayload",
  "Too many records in one sync.": "server.syncTooMany",
  "The request failed.": "server.requestFailed",
  "Pace is high relative to your body weight and leanness, which raises muscle loss risk. Consider a lighter pace or a diet break.": "adaptive.warn.muscleElevated",
  "Pace is above 0.75% of body weight per week. Keep protein high and consider strength training to protect muscle.": "adaptive.warn.muscleModerate",
  "Your logged intake and your weight trend do not add up, usually unlogged meals or water weight. Your target stays on the formula estimate until they agree.": "adaptive.warn.disagree",
  "Not enough logged data yet to personalize your target. Log meals and weigh in weekly to unlock adaptive adjustments.": "adaptive.warn.lowData",
  "Diet break active: eating at maintenance is intentional, not a setback.": "adaptive.warn.dietBreak",
  "Please enter a profile name.": "profile.error.name",
  "Weight and age must be positive numbers.": "profile.error.weightAge",
  "Body fat % must be between 1 and 70.": "profile.error.bodyFat",
  "Target weight must be a positive number.": "profile.error.targetWeight",
  "Target body fat % must be between 5 and 30.": "profile.error.targetBodyFat",
  "Daily calorie target must be a positive number.": "profile.error.targetCalories",
};

const PATTERNS: Array<{ pattern: RegExp; key: MessageKey; params: (match: RegExpMatchArray) => Record<string, string> }> = [
  {
    pattern: /^Refusing to overwrite (\d+) backed up profile\(s\) with an empty snapshot\.$/,
    key: "server.backupRefuseProfiles",
    params: (match) => ({ count: match[1] }),
  },
  {
    pattern: /^Refusing to overwrite (\d+) backed up meal\(s\) with an empty snapshot\.$/,
    key: "server.backupRefuseMeals",
    params: (match) => ({ count: match[1] }),
  },
  {
    pattern: /^This browser holds none of the (\d+) backed up profile\(s\)\. Restore the backup first, or overwrite it on purpose\.$/,
    key: "server.backupRefuseForeign",
    params: (match) => ({ count: match[1] }),
  },
  {
    pattern: /^Your deficit has been running for (\d+) weeks\. Consider a 1 to 2 week maintenance period before continuing\.$/,
    key: "adaptive.warn.dietBreakWeeks",
    params: (match) => ({ weeks: match[1] }),
  },
];

export function lookupMessage(text: string): { key: MessageKey; params?: Record<string, string> } | null {
  const trimmed = text.trim();
  const exact = EXACT[trimmed];
  if (exact) return { key: exact };
  for (const entry of PATTERNS) {
    const match = trimmed.match(entry.pattern);
    if (match) return { key: entry.key, params: entry.params(match) };
  }
  return null;
}

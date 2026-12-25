# NutriTrack

NutriTrack is a local calorie and macro tracker with optional Gemini food analysis. It runs as a Windows desktop app with a desktop dashboard, and the same codebase builds an Android app with a phone layout.

## Download

<p>
  <a href="https://github.com/cany38/NutriTrack/releases/latest/download/NutriTrack-Setup.exe"><img src="docs/assets/download-windows.svg" alt="Download for Windows" height="44" /></a>
  <a href="https://github.com/cany38/NutriTrack/releases/latest/download/NutriTrack-Android.apk"><img src="docs/assets/download-android.svg" alt="Download for Android" height="44" /></a>
</p>

If you want a single file without an installer on Windows, grab [NutriTrack.exe (portable)](https://github.com/cany38/NutriTrack/releases/latest/download/NutriTrack.exe). The installer sets up NutriTrack for the current user without admin rights, while the portable file unpacks into a temp folder on every launch and opens slower. On Android, open the downloaded APK and allow installs from that source when prompted.

## Screenshots

Every screenshot comes from the Windows desktop app using the built in sample profiles with invented data.

![Profile selection](docs/screenshots/01-profile-select.png)

![Daily summary, meals and macros](docs/screenshots/02-daily-summary.png)

![Weight trend and target estimate](docs/screenshots/03-weight-trend.png)

![Add a meal](docs/screenshots/04-add-meal.png)

![Recipes and workouts](docs/screenshots/05-recipes-workouts.png)

![Settings and device sync](docs/screenshots/06-settings.png)

## What it does

- Daily dashboard with calories, protein, carbs, fat and a target derived from your body metrics, goal and pace.
- Optional Gemini analysis from a meal photo or a short food description. Each profile stores its own Gemini API key.
- Automatic model fallback across Gemini 4 Hydrogen, 3.8 Flash, 3.7 Flash, 3.6 Flash and 3.5 Flash. Each model tracks 20 requests a day per profile, 100 in total, and the Log Food tab shows how many remain today.
- Manual meal entry for meals you already know, with no Gemini key required.
- Weight and body fat history with a trend chart, forecast, target date estimate, adaptive calorie target, planned diet breaks and weekly adherence.
- Daily check in for steps, workouts, caffeine and activity balance.
- Recipe and workout suggestions built with Gemini from your remaining calories and preferences.
- Three built in sample profiles for weight loss, maintenance and muscle gain. They carry a Sample badge and can be deleted like any other profile.
- Automatic disk backups, portable JSON backup export and import (including meal photos and profile avatars), anonymous Markdown report export and two way local network sync between Windows and Android.
- Profile photos on both platforms, plus English and Turkish in the Android app. The Windows desktop app is in English.

## Getting a Gemini key

1. Open [Google AI Studio](https://aistudio.google.com/app/apikey) and create a free API key.
2. Open the Log Food tab on Windows or the Add screen on Android.
3. Paste the key into the Gemini API key field and press Verify and Unlock.
4. The key stays attached to the active profile only. You can replace or forget it at any time.

## Privacy

- Profiles, meals, measurements, check ins, settings and your Gemini key stay on the device. On Windows they live under `%APPDATA%\NutriTrack`, and on Android they stay in app storage.
- The Gemini key is saved unencrypted in local storage and sent to the local route handler with each request. Only use it on a device you control.
- Meal photos and food descriptions go to Google Gemini only when you trigger an analysis. Meals entered by hand never leave the device.
- The local desktop server binds to `127.0.0.1` by default, so nothing on the network can reach it until you switch on phone pairing.
- Disk backups and exported JSON files hold profiles, meals and Gemini keys in plain text. Store exported files somewhere private.
- There is no telemetry, no account system and no background update check.

## Build from source

You need Node.js 20.9 or newer and npm. Building the Windows desktop app requires Windows.

```bash
npm ci
npm test
npm run lint
npm run build
npx tsc --noEmit
```

To build the Windows installer and portable exe from the project root, run `desktop\build-app.bat` or `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-desktop.ps1`. The script builds Next.js in standalone mode, copies the traced server into `desktop\server`, installs the Electron dependencies and runs `electron-builder`, writing `NutriTrack-Setup.exe` and `NutriTrack.exe` to the project root.

Next.js embeds the build directory path into its standalone output, so build from a short neutral folder like `C:\build\NutriTrack` if you do not want your Windows user path inside the packaged files.

Running `npm run dev` starts the browser version at `http://127.0.0.1:3000` with the desktop layout.

## Phone pairing and Android

The Android app builds from `src/mobile/main.tsx` with Vite and Capacitor and uses the phone layout, while Windows uses the desktop layout.

To sync over your local network, turn on Phone pairing in Settings on Windows (or turn on sharing on Android), copy the pairing line and paste it into the Device sync panel on the other device. Both devices keep their own copy of the data and merge changes in both directions, including meal photos and avatars. Keep the sharing device open while syncing. You can also move data manually between devices with Export file and Import file in the Disk backup panel or on the welcome screen.

To assemble Android APKs locally, place a JDK 21 and the Android SDK under `.toolchains` as expected by `scripts\build-apk.bat`, then run that script. It runs the Vite build, syncs Capacitor and invokes the Gradle wrapper, placing the APKs under `android\app\build\outputs\apk`.

## Known limits

- The Windows exe files are not code signed, so Windows SmartScreen may warn on first run. Choose More info and then Run anyway.
- Calorie and macro numbers are rough estimates. NutriTrack is not a medical device and gives no medical advice, so check with a doctor before making big changes to your diet.
- The portable exe extracts itself on every launch and opens slower than the installed app.
- The Windows desktop app is English only, while Android includes English and Turkish.
- Each sync round transfers the full record set with photos, so a large photo history makes syncing slower.
- There is no automatic updater. Download newer releases manually from GitHub.

The code and documentation were written with help from AI coding tools.

## License

MIT + NO CLAUDE License (`MITNC-1.0`). Free to use, copy, modify and distribute for everyone except Anthropic, PBC and Claude related systems. See [LICENSE](LICENSE).

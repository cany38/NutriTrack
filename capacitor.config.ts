import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.cany38.nutritrack",
  appName: "NutriTrack",
  webDir: "dist-mobile",
  server: {
    androidScheme: "https",
    cleartext: false,
  },
  plugins: {
    // The app is always dark, so the status and gesture bars need light icons
    // whatever the phone's own theme is. Insets reach the page as CSS
    // variables, which the layout reads for the top bar and the bottom menu.
    SystemBars: {
      style: "DARK",
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
    },
  },
  // No android.webContentsDebuggingEnabled on purpose: left out, Capacitor
  // enables remote debugging only for a debuggable build, never for the
  // release APK, where it would hand chrome://inspect the stored health data.
};

export default config;
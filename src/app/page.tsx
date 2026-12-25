"use client";

import { useActiveProfile } from "@/lib/storage";
import { ensureHostSession } from "@/lib/host-session";
import { isStandalone } from "@/lib/platform";
import { ProfileGate as DesktopProfileGate } from "./_components/desktop/ProfileGate";
import { Dashboard as DesktopDashboard } from "./_components/desktop/Dashboard";
import { ProfileGate as MobileProfileGate } from "./_components/ProfileGate";
import { Dashboard as MobileDashboard } from "./_components/Dashboard";

// The launcher hands this browser the host secret in the address bar fragment.
// It has to land in the cookie before anything calls the local API.
ensureHostSession();

export default function Home() {
  const profile = useActiveProfile();
  const mobile = isStandalone();

  if (profile === null) {
    return mobile ? <MobileProfileGate /> : <DesktopProfileGate />;
  }

  return mobile ? <MobileDashboard profile={profile} /> : <DesktopDashboard profile={profile} />;
}

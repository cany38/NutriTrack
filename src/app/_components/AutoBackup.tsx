"use client";

import { useEffect, useRef } from "react";
import { postBackup } from "@/lib/backup-client";
import { subscribe } from "@/lib/storage";

const DEBOUNCE_MS = 3000;
const MIN_INTERVAL_MS = 1000;

/**
 * Module scoped so a remount cannot double write. React runs effects twice in
 * development, and this app is served by `next dev`, so without this every
 * backup would land twice and halve the useful history depth.
 */
let lastSavedAt = 0;

/**
 * Keeps the disk backup current for as long as the app is open.
 *
 * Mounted once near the root rather than inside the settings screen, so a
 * change is captured whether or not the user ever opens settings. Failures stay
 * silent here; the settings panel is where backup state is reported.
 */
export function useAutoBackup(): void {
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const save = () => {
      if (Date.now() - lastSavedAt < MIN_INTERVAL_MS) return;
      lastSavedAt = Date.now();
      postBackup().catch(() => undefined);
    };
    const schedule = () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(save, DEBOUNCE_MS);
    };
    // One backup on open guarantees a copy exists even in a session that changes nothing.
    save();
    const unsubscribe = subscribe(schedule);
    return () => {
      unsubscribe();
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);
}

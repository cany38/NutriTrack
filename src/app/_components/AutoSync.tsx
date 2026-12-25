"use client";

import { useEffect, useRef } from "react";
import { isStandalone } from "@/lib/platform";
import { notifyExternalChange, subscribe } from "@/lib/storage";
import { getSyncHub, syncWithHub } from "@/lib/sync-client";

const START_DELAY_MS = 4000;
const CHANGE_DEBOUNCE_MS = 5000;
const INTERVAL_MS = 15 * 60 * 1000;

/**
 * Keeps this device in step with the other one while the app is open.
 *
 * Mounted once near the root. On the computer the hub is its own server, so
 * local edits are also debounced into the hub within seconds; a phone syncing
 * right after a meal is logged on the computer sees the new record without
 * waiting for the periodic poll. Failures stay silent here; the sync panel is
 * where a sync is reported.
 */
export function useAutoSync(): void {
  const running = useRef(false);
  const suppressChange = useRef(false);

  useEffect(() => {
    if (isStandalone() && !getSyncHub()) return;
    let interval = 0;
    let debounce = 0;

    const run = () => {
      if (running.current) return;
      running.current = true;
      syncWithHub()
        .then(() => {
          suppressChange.current = true;
          try {
            notifyExternalChange();
          } finally {
            suppressChange.current = false;
          }
        })
        .catch(() => undefined)
        .finally(() => {
          running.current = false;
        });
    };

    const start = window.setTimeout(() => {
      run();
      interval = window.setInterval(run, INTERVAL_MS);
    }, START_DELAY_MS);

    const unsubscribe = subscribe(() => {
      if (suppressChange.current) return;
      if (isStandalone() || getSyncHub()) return;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(run, CHANGE_DEBOUNCE_MS);
    });

    return () => {
      window.clearTimeout(start);
      window.clearTimeout(debounce);
      window.clearInterval(interval);
      unsubscribe();
    };
  }, []);
}
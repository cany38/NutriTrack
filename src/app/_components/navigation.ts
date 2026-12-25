"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Screen and sheet history for the phone app.
 *
 * Every screen change and every open sheet becomes a browser history entry, so
 * the Android Back button (which MainActivity routes into the WebView history)
 * closes the open sheet first, then returns to Today, then leaves the app. The
 * screen sits in the `screen` query parameter so a reload keeps it, and both the
 * Next build and the WebView build read it the same way.
 */

export type Screen = "today" | "progress" | "add" | "checkin" | "plan" | "settings";

export const TAB_SCREENS = ["today", "progress", "add", "checkin", "plan"] as const satisfies readonly Screen[];

const ALL_SCREENS: readonly Screen[] = [...TAB_SCREENS, "settings"];
const PARAM = "screen";

function isScreen(value: unknown): value is Screen {
  return typeof value === "string" && (ALL_SCREENS as readonly string[]).includes(value);
}

function screenFromLocation(): Screen {
  if (typeof window === "undefined") return "today";
  const value = new URLSearchParams(window.location.search).get(PARAM);
  return isScreen(value) ? value : "today";
}

function urlFor(screen: Screen): string {
  const url = new URL(window.location.href);
  if (screen === "today") url.searchParams.delete(PARAM);
  else url.searchParams.set(PARAM, screen);
  return `${url.pathname}${url.search}${url.hash}`;
}

// One popstate listener for the whole app decides who a Back press belongs to:
// the newest open sheet first, the screen otherwise.
const sheetClosers: Array<() => void> = [];
let ownBackPresses = 0;
let screenListener: (() => void) | null = null;
let listening = false;

function handlePopState() {
  if (ownBackPresses > 0) {
    ownBackPresses -= 1;
    return;
  }
  const closeSheet = sheetClosers.pop();
  if (closeSheet) {
    closeSheet();
    return;
  }
  screenListener?.();
}

function ensureListening() {
  if (listening || typeof window === "undefined") return;
  window.addEventListener("popstate", handlePopState);
  listening = true;
}

export interface ScreenNavigation {
  screen: Screen;
  navigate: (next: Screen) => void;
  /** Leaves an overlay screen such as settings for wherever it was opened from. */
  goBack: () => void;
}

export function useScreenNavigation(): ScreenNavigation {
  const [screen, setScreen] = useState<Screen>(screenFromLocation);
  const screenRef = useRef(screen);
  // True when an entry this hook pushed sits on top of the history stack, so
  // stepping back is a real Back press rather than leaving the page.
  const pushedRef = useRef(false);
  const scrollPositions = useRef(new Map<Screen, number>());

  useEffect(() => {
    ensureListening();
    screenListener = () => {
      const next = screenFromLocation();
      if (next === "today") pushedRef.current = false;
      scrollPositions.current.set(screenRef.current, window.scrollY);
      screenRef.current = next;
      setScreen(next);
    };
    return () => {
      screenListener = null;
    };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, scrollPositions.current.get(screen) ?? 0);
  }, [screen]);

  const show = useCallback((next: Screen) => {
    scrollPositions.current.set(screenRef.current, window.scrollY);
    if (next === screenRef.current) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    screenRef.current = next;
    setScreen(next);
  }, []);

  const navigate = useCallback((next: Screen) => {
    const current = screenRef.current;
    if (next === current) {
      show(next);
      return;
    }
    if (next === "today" && pushedRef.current) {
      window.history.back();
      return;
    }
    if (current === "today" || next === "settings") {
      window.history.pushState(null, "", urlFor(next));
      pushedRef.current = true;
    } else {
      window.history.replaceState(null, "", urlFor(next));
    }
    show(next);
  }, [show]);

  const goBack = useCallback(() => {
    if (pushedRef.current) {
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", urlFor("today"));
    show("today");
  }, [show]);

  return { screen, navigate, goBack };
}

/**
 * Lets the Back button close a sheet or dialog while it is open. The history
 * entry is added a tick after opening, so React's development double mount
 * never leaves a stray entry behind.
 */
export function useBackToClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    ensureListening();
    let pushed = false;
    const closer = () => onCloseRef.current();
    const timer = window.setTimeout(() => {
      window.history.pushState(window.history.state, "", window.location.href);
      sheetClosers.push(closer);
      pushed = true;
    }, 0);
    return () => {
      window.clearTimeout(timer);
      const index = sheetClosers.lastIndexOf(closer);
      if (pushed && index !== -1) {
        // Closed from the sheet itself: remove the entry it added.
        sheetClosers.splice(index, 1);
        ownBackPresses += 1;
        window.history.back();
      }
    };
  }, [open]);
}

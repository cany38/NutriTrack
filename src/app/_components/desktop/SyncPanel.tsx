"use client";

import { useEffect, useState } from "react";
import { isStandalone } from "@/lib/platform";
import {
  SyncError,
  clearSyncHub,
  getSyncHub,
  parsePairingLine,
  setSyncHub,
  syncWithHub,
  type SyncHub,
  type SyncOutcome,
} from "@/lib/sync-client";
import { notifyExternalChange } from "@/lib/storage";
import { clearHostSession, setHostSession } from "@/lib/host-session";
import { isDesktopApp, setDesktopLanSharing } from "@/lib/desktop-bridge";
import { createTranslator } from "@/lib/i18n";
import { Button, Card, CardHeader, Input } from "./ui";

const LAST_SYNC_KEY = "ht:syncLast";

function SyncIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 8h13m0 0l-3.5-3.5M17 8l-3.5 3.5M20 16H7m0 0l3.5-3.5M7 16l3.5 3.5" />
    </svg>
  );
}

function CopyIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" />
    </svg>
  );
}

interface PairingInfo {
  lan: boolean;
  urls: string[];
}

interface LanSharing {
  enabled: boolean;
  address: string | null;
  port: number;
  pairingUrl: string | null;
}

function readLanSharing(value: Record<string, unknown>): LanSharing | null {
  const enabled = value.enabled === true;
  return {
    enabled,
    address: typeof value.address === "string" ? value.address : null,
    port: typeof value.port === "number" ? value.port : 0,
    pairingUrl: typeof value.pairingUrl === "string" ? value.pairingUrl : null,
  };
}

function readLastOutcome(): SyncOutcome | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LAST_SYNC_KEY) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return null;
    const outcome = parsed as Partial<SyncOutcome>;
    return typeof outcome.finishedAt === "string" ? (outcome as SyncOutcome) : null;
  } catch {
    return null;
  }
}

export function SyncPanel() {
  const { t, dateTime, message } = createTranslator("en");
  const desktop = isDesktopApp();
  const [hub, setHub] = useState<SyncHub | null>(null);
  const [pairing, setPairing] = useState<PairingInfo | null>(null);
  const [pairingReady, setPairingReady] = useState(false);
  const [sharing, setSharing] = useState<LanSharing | null>(null);
  const [line, setLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [desktopBusy, setDesktopBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<SyncOutcome | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  function formatWhen(iso: string): string {
    return dateTime(iso, { dateStyle: "medium", timeStyle: "short" });
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setHub(getSyncHub());
      setLast(readLastOutcome());
    });
    fetch(isStandalone() ? "/api/lan-server" : "/api/sync/pair")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        if (cancelled || typeof data !== "object" || data === null) return;
        const record = data as Record<string, unknown>;
        if (isStandalone()) {
          setSharing(readLanSharing(record));
          return;
        }
        setPairing({
          lan: record.lan === true,
          urls: Array.isArray(record.urls) ? record.urls.filter((url): url is string => typeof url === "string") : [],
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setPairingReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function copyToClipboard(text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "absolute";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopiedUrl(text);
      window.setTimeout(() => setCopiedUrl(null), 2500);
    } catch {}
  }

  async function pair() {
    setError(null);
    setStatus(null);
    try {
      const parsed = parsePairingLine(line);
      setSyncHub(parsed);
      setHub(parsed);
      setLine("");
      setStatus(t("sync.status.paired", { label: parsed.label }));
    } catch (cause) {
      setError(cause instanceof Error ? message(cause.message) : t("sync.error.pairingFailed"));
    }
  }

  function forget() {
    clearSyncHub();
    setHub(null);
    setStatus(t("sync.status.forgotten"));
    setError(null);
  }

  async function toggleDesktopSharing() {
    if (!desktop) return;
    setDesktopBusy(true);
    setError(null);
    setStatus(null);
    try {
      const next = !(pairing?.lan ?? false);
      const result = await setDesktopLanSharing(next);
      if (result.enabled && result.hostToken) {
        setHostSession(result.hostToken);
      } else {
        clearHostSession();
      }
      if (result.enabled && !hub) {
        await syncWithHub(null).catch(() => undefined);
      }
      const response = await fetch("/api/sync/pair");
      const data: unknown = response.ok ? await response.json().catch(() => null) : null;
      if (typeof data === "object" && data !== null) {
        const record = data as Record<string, unknown>;
        setPairing({
          lan: record.lan === true,
          urls: Array.isArray(record.urls) ? record.urls.filter((url): url is string => typeof url === "string") : [],
        });
      } else {
        setPairing({ lan: result.enabled, urls: [] });
      }
      setStatus(result.enabled ? t("sync.status.sharingOn") : t("sync.status.sharingOff"));
    } catch (cause) {
      setError(cause instanceof Error ? message(cause.message) : t("sync.desktop.failed"));
    } finally {
      setDesktopBusy(false);
    }
  }

  async function toggleSharing() {
    const next = !(sharing?.enabled ?? false);
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const response = await fetch("/api/lan-server", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || typeof data !== "object" || data === null) {
        const msg = typeof data === "object" && data !== null ? (data as { error?: unknown }).error : undefined;
        throw new Error(typeof msg === "string" ? msg : t("sync.error.sharingFailed"));
      }
      setSharing(readLanSharing(data as Record<string, unknown>));
      setStatus(next ? t("sync.status.sharingOn") : t("sync.status.sharingOff"));
    } catch (cause) {
      setError(cause instanceof Error ? message(cause.message) : t("sync.error.sharingFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    if (isStandalone() && !hub) {
      setError(t("sync.error.pasteFirst"));
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const outcome = await syncWithHub(hub);
      notifyExternalChange();
      setLast(outcome);
      try {
        localStorage.setItem(LAST_SYNC_KEY, JSON.stringify(outcome));
      } catch {}
      setStatus(
        t("sync.status.synced", {
          date: formatWhen(outcome.finishedAt),
          total: outcome.total,
          pulled: outcome.pulled,
        })
      );
    } catch (cause) {
      setError(cause instanceof SyncError ? message(cause.message) : t("sync.error.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="rounded-[var(--radius-xl)] border border-border bg-surface overflow-hidden">
      <CardHeader
        title={t("sync.title")}
        description={t("sync.desc")}
        icon={<SyncIcon className="h-4 w-4" />}
      />
      <div className="space-y-4 p-5">
        <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4">
          <p className="text-xs font-semibold text-text-primary">{t("sync.last")}</p>
          {last ? (
            <>
              <p className="mt-1 text-sm font-semibold text-text-primary">{formatWhen(last.finishedAt)}</p>
              <p className="mt-1 text-xs text-text-tertiary">
                {t("sync.lastDetails", { total: last.total, pulled: last.pulled })}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold text-text-secondary">{t("sync.never")}</p>
          )}
        </div>

        <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4">
          <p className="text-xs font-semibold text-text-primary">{t("sync.pairedWith")}</p>
          {hub ? (
            <>
              <p className="mt-1 text-sm font-semibold text-text-primary">{hub.label || hub.url || t("sync.thisComputer")}</p>
              <p className="mt-1 break-all font-mono text-xs text-text-tertiary">{hub.url || t("sync.ownServer")}</p>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold text-text-secondary">
              {isStandalone() ? t("sync.nothingYet") : t("sync.ownServer")}
            </p>
          )}
        </div>

        {hub ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" size="md" onClick={() => void syncNow()} disabled={busy}>
              {busy ? t("sync.action.syncing") : t("sync.action.syncNow")}
            </Button>
            <Button type="button" variant="ghost" size="md" onClick={forget} disabled={busy}>
              {t("sync.action.forget")}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Input
              label={t("sync.label.pairingLine")}
              name="pairingLine"
              value={line}
              placeholder="http://192.168.1.10:3000#pair=..."
              onChange={(event) => setLine(event.target.value)}
              hint={t("sync.hint.pairingLine")}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="primary" size="md" onClick={() => void pair()} disabled={line.trim().length === 0}>
                {t("sync.action.pair")}
              </Button>
              <Button type="button" variant="ghost" size="md" onClick={() => void syncNow()} disabled={busy || isStandalone()}>
                {busy ? t("sync.action.syncing") : t("sync.action.syncNow")}
              </Button>
            </div>
          </div>
        )}

        {isStandalone() && (
          <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4 space-y-3">
            <p className="text-xs font-semibold text-text-primary">{t("sync.share.title")}</p>
            <p className="text-xs text-text-tertiary leading-relaxed">
              {t("sync.share.desc")}
            </p>
            <Button type="button" variant="secondary" size="md" onClick={() => void toggleSharing()} disabled={busy}>
              {sharing?.enabled ? t("sync.share.turnOff") : t("sync.share.turnOn")}
            </Button>

            {sharing?.enabled && sharing.pairingUrl && (
              <div className="mt-3 space-y-2 rounded-[var(--radius-md)] border border-border bg-surface p-3">
                <p className="break-all font-mono text-xs text-text-primary select-all">
                  {sharing.pairingUrl}
                </p>
                <Button
                  type="button"
                  variant="subtle"
                  size="md"
                  className="w-full justify-center"
                  onClick={() => copyToClipboard(sharing.pairingUrl!)}
                >
                  <CopyIcon className="h-4 w-4 mr-1.5" />
                  {copiedUrl === sharing.pairingUrl ? t("sync.action.copied") : t("sync.action.copyUrl")}
                </Button>
                <p className="text-xs leading-relaxed text-text-tertiary">
                  {t("sync.share.warning")}
                </p>
              </div>
            )}
            {sharing?.enabled && !sharing.pairingUrl && (
              <p className="text-xs leading-relaxed text-text-tertiary">
                {t("sync.share.noAddress")}
              </p>
            )}
          </div>
        )}

        {desktop && (
          <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4 space-y-3">
            <p className="text-xs font-semibold text-text-primary">{t("sync.desktop.title")}</p>
            <p className="text-xs leading-relaxed text-text-tertiary">{t("sync.desktop.desc")}</p>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void toggleDesktopSharing()}
              disabled={desktopBusy || busy || !pairingReady}
            >
              {desktopBusy ? t("sync.desktop.busy") : pairing?.lan ? t("sync.desktop.turnOff") : t("sync.desktop.turnOn")}
            </Button>
          </div>
        )}

        {!isStandalone() && pairing?.lan && (
          <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4 space-y-3">
            <p className="text-xs font-semibold text-text-primary">{t("sync.computer.shareTitle")}</p>
            {pairing.urls.map((url) => (
              <div key={url} className="space-y-2 rounded-[var(--radius-md)] border border-border bg-surface p-3">
                <p className="break-all font-mono text-xs text-text-primary select-all">{url}</p>
                <Button
                  type="button"
                  variant="subtle"
                  size="md"
                  className="w-full justify-center"
                  onClick={() => copyToClipboard(url)}
                >
                  <CopyIcon className="h-4 w-4 mr-1.5" />
                  {copiedUrl === url ? t("sync.action.copied") : t("sync.action.copyUrl")}
                </Button>
              </div>
            ))}
            <p className="text-xs leading-relaxed text-text-tertiary">
              {t("sync.computer.shareNote")}
            </p>
          </div>
        )}

        {!isStandalone() && !desktop && pairing && !pairing.lan && (
          <p className="text-xs leading-relaxed text-text-tertiary">
            {t("sync.computer.offNote")}
          </p>
        )}

        {status && <p className="text-xs font-medium text-accent">{status}</p>}
        {error && (
          <p role="alert" className="rounded-[var(--radius-lg)] border border-danger/20 bg-danger-bg p-3.5 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

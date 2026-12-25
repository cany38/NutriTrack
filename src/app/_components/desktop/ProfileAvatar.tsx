"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { avatarRepository } from "@/lib/db";
import type { Profile } from "@/lib/storage";
import { upsertProfile } from "@/lib/storage";
import { Button, CameraIcon, ConfirmDialog } from "./ui";

// ==========================================
// Avatar image display (loads from IndexedDB)
// ==========================================
export function ProfileAvatarImage({
  profile,
  size = 44,
  className = "",
  fallback,
}: {
  profile: Pick<Profile, "id" | "name" | "avatarImageId">;
  size?: number;
  className?: string;
  fallback?: React.ReactNode;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!profile.avatarImageId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync avatar load from IndexedDB requires state update
      setSrc(null);
      return;
    }
    let url: string | undefined;
    let cancelled = false;
    avatarRepository
      .get(profile.id)
      .then((blob) => {
        if (cancelled) return;
        if (blob) {
          url = URL.createObjectURL(blob);
          setSrc(url);
        } else {
          setSrc(null);
        }
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [profile.id, profile.avatarImageId]);

  const initial = profile.name.charAt(0).toUpperCase() || "?";

  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={profile.name} width={size} height={size} className={`object-cover shrink-0 ${className}`} style={{ width: size, height: size }} />;
  }

  if (fallback !== undefined) return <>{fallback}</>;

  return (
    <div
      className={`flex items-center justify-center bg-surface-overlay text-text-primary font-bold border border-border shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-label={profile.name}
    >
      {initial}
    </div>
  );
}

// ==========================================
// Square crop dialog - WhatsApp style
// ==========================================
const VIEWPORT = 280;
const OUTPUT = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function clampOffset(offsetX: number, offsetY: number, effectiveScale: number, naturalW: number, naturalH: number) {
  const displayedW = naturalW * effectiveScale;
  const displayedH = naturalH * effectiveScale;
  const maxX = Math.max(0, (displayedW - VIEWPORT) / 2);
  const maxY = Math.max(0, (displayedH - VIEWPORT) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, offsetX)),
    y: Math.max(-maxY, Math.min(maxY, offsetY)),
  };
}

export function AvatarCropDialog({
  open,
  imageSrc,
  onClose,
  onConfirm,
}: {
  open: boolean;
  imageSrc: string | null;
  onClose: () => void;
  onConfirm: (blob: Blob) => void;
}) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [baseScale, setBaseScale] = useState(1);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);

  // Load image to get natural size
  useEffect(() => {
    if (!open || !imageSrc) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset crop state when dialog opens with new image
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setNatural(null);
    const img = new Image();
    img.src = imageSrc;
    img.onload = () => {
      setNatural({ w: img.naturalWidth, h: img.naturalHeight });
      const base = Math.max(VIEWPORT / img.naturalWidth, VIEWPORT / img.naturalHeight);
      setBaseScale(base);
    };
    img.onerror = () => setNatural(null);
  }, [open, imageSrc]);

  const effectiveScale = natural ? baseScale * zoom : 1;

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!natural) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setDragging(true);
      dragRef.current = { startX: e.clientX, startY: e.clientY, originX: offset.x, originY: offset.y };
    },
    [natural, offset]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging || !dragRef.current || !natural) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const nextX = dragRef.current.originX + dx;
      const nextY = dragRef.current.originY + dy;
      const clamped = clampOffset(nextX, nextY, effectiveScale, natural.w, natural.h);
      setOffset(clamped);
    },
    [dragging, natural, effectiveScale]
  );

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    setDragging(false);
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  }, []);

  const handleZoomChange = (v: number) => {
    if (!natural) return;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v));
    setZoom(nextZoom);
    const nextEffective = baseScale * nextZoom;
    const clamped = clampOffset(offset.x, offset.y, nextEffective, natural.w, natural.h);
    setOffset(clamped);
  };

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  async function handleSave() {
    if (!imageSrc || !natural) return;
    setSaving(true);
    try {
      const img = new Image();
      img.src = imageSrc;
      // Ensure image decoded
      if (img.decode) await img.decode();
      else await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("decode failed")); });

      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT;
      canvas.height = OUTPUT;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas failed");
      // Fill background to avoid transparent edges
      ctx.fillStyle = "#0d141e";
      ctx.fillRect(0, 0, OUTPUT, OUTPUT);
      const scaleFactor = OUTPUT / VIEWPORT;
      ctx.save();
      ctx.scale(scaleFactor, scaleFactor);
      ctx.translate(VIEWPORT / 2 + offset.x, VIEWPORT / 2 + offset.y);
      ctx.scale(effectiveScale, effectiveScale);
      ctx.drawImage(img, -natural.w / 2, -natural.h / 2, natural.w, natural.h);
      ctx.restore();

      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("toBlob failed");
      onConfirm(blob);
    } catch {
      // fallback: try png
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const displayedW = natural ? natural.w * effectiveScale : 0;
  const displayedH = natural ? natural.h * effectiveScale : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Adjust photo">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-[var(--radius-lg)] border border-border bg-surface shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-surface-raised/40">
          <div>
            <h2 className="text-sm font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              Adjust photo
            </h2>
            <p className="text-xs text-text-tertiary mt-0.5">Drag inside the square, zoom from below</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </Button>
        </div>

        <div className="p-5 flex flex-col items-center gap-4 overflow-auto">
          {/* Viewport */}
          <div
            ref={containerRef}
            className="relative overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised select-none touch-none shrink-0"
            style={{ width: VIEWPORT, height: VIEWPORT, cursor: dragging ? "grabbing" : "grab" }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            {imageSrc && natural && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={imgRef}
                src={imageSrc}
                alt="Crop preview"
                draggable={false}
                className="absolute max-w-none select-none pointer-events-none"
                style={{
                  width: displayedW,
                  height: displayedH,
                  left: `calc(50% - ${displayedW / 2}px + ${offset.x}px)`,
                  top: `calc(50% - ${displayedH / 2}px + ${offset.y}px)`,
                }}
              />
            )}
            {/* Grid overlay 3x3 like WhatsApp */}
            <div className="pointer-events-none absolute inset-0 border border-white/10">
              <div className="absolute inset-0 grid grid-cols-3 grid-rows-3">
                <div className="border-r border-white/10" />
                <div className="border-r border-white/10" />
                <div />
                <div className="border-r border-t border-white/10" />
                <div className="border-r border-t border-white/10" />
                <div className="border-t border-white/10" />
                <div className="border-r border-t border-white/10" />
                <div className="border-r border-t border-white/10" />
                <div className="border-t border-white/10" />
              </div>
            </div>
            {/* Center hint */}
            <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]" />
          </div>

          {/* Zoom control */}
          <div className="w-full max-w-[280px] flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-widest text-text-tertiary">Zoom</span>
              <span className="font-mono text-xs text-text-secondary">{zoom.toFixed(1)}x</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleZoomChange(zoom - 0.2)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-raised text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors"
                aria-label="Zoom out"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14" /></svg>
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.05}
                value={zoom}
                onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
                className="flex-1 accent-[var(--accent)] h-1"
                aria-label="Zoom"
              />
              <button
                type="button"
                onClick={() => handleZoomChange(zoom + 0.2)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-raised text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors"
                aria-label="Zoom in"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" /></svg>
              </button>
            </div>
            <p className="text-[11px] text-text-tertiary">Drag the photo to position it inside the square. Like a WhatsApp profile photo.</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border bg-surface-raised/40 px-5 py-4">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={handleSave} disabled={saving || !natural}>
            {saving ? "Saving" : "Confirm"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// Managed picker for existing profile (immediate save with confirmation)
// ==========================================
export function ManagedAvatarPicker({ profile }: { profile: Profile }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [pendingBlob, setPendingBlob] = useState<Blob | null>(null);
  const [confirmAddOpen, setConfirmAddOpen] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasAvatar = Boolean(profile.avatarImageId);

  function openFile() {
    setError(null);
    fileRef.current?.click();
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset input to allow selecting the same file again
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select a photo.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Photo is too large. Max 10MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setCropSrc(result);
      setCropOpen(true);
    };
    reader.onerror = () => setError("Could not read photo.");
    reader.readAsDataURL(file);
  }

  function handleCropConfirm(blob: Blob) {
    setPendingBlob(blob);
    setCropOpen(false);
    setConfirmAddOpen(true);
  }

  async function confirmAdd() {
    if (!pendingBlob) return;
    try {
      await avatarRepository.put(profile.id, pendingBlob);
      upsertProfile({ ...profile, avatarImageId: profile.id });
      setPendingBlob(null);
      setCropSrc(null);
      setConfirmAddOpen(false);
    } catch {
      setError("Could not save photo. Try again.");
      setConfirmAddOpen(false);
    }
  }

  async function confirmRemove() {
    try {
      await avatarRepository.delete(profile.id).catch(() => undefined);
      const next: Profile = { ...profile };
      delete (next as unknown as Record<string, unknown>).avatarImageId;
      upsertProfile(next);
      setConfirmRemoveOpen(false);
    } catch {
      setError("Could not delete photo.");
      setConfirmRemoveOpen(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-4">
        <div className="relative">
          <ProfileAvatarImage profile={profile} size={72} className="rounded-full" />
          {hasAvatar ? (
            <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-[#071019] border-2 border-surface text-[11px]">✓</span>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={openFile}>
              <CameraIcon className="h-3.5 w-3.5" />
              {hasAvatar ? "Change" : "Add photo"}
            </Button>
            {hasAvatar && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemoveOpen(true)} className="text-danger hover:text-danger">
                Remove
              </Button>
            )}
          </div>
          <p className="text-[11px] text-text-tertiary">Cropped as a square. Adjust with zoom and drag.</p>
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/jpg" className="hidden" onChange={handleFile} aria-hidden />

      <AvatarCropDialog open={cropOpen} imageSrc={cropSrc} onClose={() => { setCropOpen(false); setCropSrc(null); }} onConfirm={handleCropConfirm} />

      <ConfirmDialog
        open={confirmAddOpen}
        title="Save photo?"
        description="The cropped photo will update your profile. Are you sure?"
        confirmLabel="Save"
        onConfirm={confirmAdd}
        onCancel={() => { setConfirmAddOpen(false); setPendingBlob(null); }}
      />
      <ConfirmDialog
        open={confirmRemoveOpen}
        title="Remove photo?"
        description="The profile photo will be removed. Are you sure?"
        confirmLabel="Remove"
        onConfirm={confirmRemove}
        onCancel={() => setConfirmRemoveOpen(false)}
      />
    </div>
  );
}

// ==========================================
// Controlled picker for create/edit form (staged blob, not yet persisted)
// ==========================================
export function ControlledAvatarPicker({
  profile,
  pendingBlob,
  pendingPreview,
  onChange,
}: {
  profile?: Pick<Profile, "id" | "name" | "avatarImageId"> | null;
  pendingBlob: Blob | null;
  pendingPreview: string | null;
  onChange: (blob: Blob | null, preview: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [stagedForConfirm, setStagedForConfirm] = useState<Blob | null>(null);
  const [confirmAddOpen, setConfirmAddOpen] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasAnyAvatar = Boolean(pendingPreview || profile?.avatarImageId);

  // Show pending preview if exists, otherwise show existing avatar via ProfileAvatarImage
  // For controlled mode we render pendingPreview directly if present

  function openFile() {
    setError(null);
    fileRef.current?.click();
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select a photo.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Photo is too large. Max 10MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCropSrc(reader.result as string);
      setCropOpen(true);
    };
    reader.onerror = () => setError("Could not read photo.");
    reader.readAsDataURL(file);
  }

  function handleCropConfirm(blob: Blob) {
    setStagedForConfirm(blob);
    setCropOpen(false);
    setConfirmAddOpen(true);
  }

  function confirmAdd() {
    if (!stagedForConfirm) return;
    const url = URL.createObjectURL(stagedForConfirm);
    // Revoke previous preview if it is a blob URL
    if (pendingPreview && pendingPreview.startsWith("blob:")) {
      try { URL.revokeObjectURL(pendingPreview); } catch {}
    }
    onChange(stagedForConfirm, url);
    setStagedForConfirm(null);
    setCropSrc(null);
    setConfirmAddOpen(false);
  }

  function handleRemoveRequest() {
    if (pendingBlob || pendingPreview) {
      setConfirmRemoveOpen(true);
    } else if (profile?.avatarImageId) {
      setConfirmRemoveOpen(true);
    }
  }

  function confirmRemove() {
    if (pendingPreview && pendingPreview.startsWith("blob:")) {
      try { URL.revokeObjectURL(pendingPreview); } catch {}
    }
    onChange(null, null);
    setConfirmRemoveOpen(false);
    // Note: if editing an existing profile and the user confirms removal, the parent form should handle deletion on submit.
    // The parent checks pendingBlob null and a flag.
    setError(null);
  }

  const displayPreview = pendingPreview;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-4">
        <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-full border border-border bg-surface-raised">
          {displayPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={displayPreview} alt="Profile preview" className="h-full w-full object-cover" />
          ) : profile?.avatarImageId ? (
            <ProfileAvatarImage profile={profile} size={72} className="rounded-full" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-surface-overlay text-text-primary font-bold text-xl">
              {(profile?.name ?? "?").charAt(0).toUpperCase() || "?"}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={openFile}>
              <CameraIcon className="h-3.5 w-3.5" />
              {hasAnyAvatar ? "Change" : "Add photo"}
            </Button>
            {hasAnyAvatar && (
              <Button type="button" size="sm" variant="ghost" onClick={handleRemoveRequest} className="text-danger hover:text-danger">
                Remove
              </Button>
            )}
          </div>
          <p className="text-[11px] text-text-tertiary">Square crop. Adjust with zoom and drag, not placed instantly.</p>
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/jpg" className="hidden" onChange={handleFile} aria-hidden />

      <AvatarCropDialog open={cropOpen} imageSrc={cropSrc} onClose={() => { setCropOpen(false); setCropSrc(null); }} onConfirm={handleCropConfirm} />

      <ConfirmDialog
        open={confirmAddOpen}
        title="Use photo?"
        description="The cropped photo will be added as your profile photo. Are you sure?"
        confirmLabel="Add"
        onConfirm={confirmAdd}
        onCancel={() => { setConfirmAddOpen(false); setStagedForConfirm(null); }}
      />
      <ConfirmDialog
        open={confirmRemoveOpen}
        title="Remove photo?"
        description="The selected photo will be removed. Are you sure?"
        confirmLabel="Remove"
        onConfirm={confirmRemove}
        onCancel={() => setConfirmRemoveOpen(false)}
      />
    </div>
  );
}

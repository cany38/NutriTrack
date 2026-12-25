"use client";

import { useEffect, useState } from "react";
import { imageRepository } from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { CameraIcon } from "./ui";

export function EntryImage({ imageId, legacyImageUrl, alt, variant = "thumbnail" }: { imageId?: string; legacyImageUrl?: string; alt: string; variant?: "thumbnail" | "detail" }) {
  const { t } = useI18n();
  const [loaded, setLoaded] = useState<{ imageId: string; url: string } | null>(null);

  useEffect(() => {
    if (!imageId) return;
    let objectUrl: string | undefined;
    let cancelled = false;
    imageRepository.get(imageId).then(blob => {
      // A late result for an unmounted or replaced image would leak its URL.
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setLoaded({ imageId, url: objectUrl });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageId]);

  // Only the URL loaded for the current id counts, so a stale photo never shows under another meal.
  const src = loaded && loaded.imageId === imageId ? loaded.url : legacyImageUrl;
  if (!src) return variant === "detail" ? (
    <div className="flex h-64 w-full flex-col items-center justify-center gap-3 rounded-[var(--radius-md)] border border-dashed border-border-strong bg-surface-raised/60 text-text-tertiary" aria-label={t("entry.noImage")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-surface text-accent"><CameraIcon className="h-5 w-5" /></span>
      <span className="text-xs">{t("entry.noPhotoSaved")}</span>
    </div>
  ) : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded bg-surface-raised border border-border text-text-tertiary" aria-label={t("entry.noImage")}><CameraIcon className="h-4 w-4" /></div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={variant === "detail" ? "h-72 w-full rounded-[var(--radius-md)] border border-border object-cover" : "h-14 w-14 shrink-0 rounded border border-border object-cover"} />;
}

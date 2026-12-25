"use client";

import { useI18n } from "@/lib/i18n";

export function PrivacyNotice() {
  const { t } = useI18n();
  return <p className="text-[13px] leading-relaxed text-text-tertiary">{t("privacy.notice")}</p>;
}

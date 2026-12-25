import { useMemo } from "react";
import { getLanguage, useLanguage, type Language } from "../storage";
import { en, type MessageKey } from "./en";
import { lookupMessage } from "./messages";
import { tr } from "./tr";

export type { MessageKey };
export type TranslateParams = Record<string, string | number>;

const catalogs: Record<Language, Record<MessageKey, string>> = { en, tr };

export const LOCALES: Record<Language, string> = { en: "en-US", tr: "tr-TR" };

export const LANGUAGE_OPTIONS: ReadonlyArray<{ value: Language; label: string }> = [
  { value: "en", label: "English" },
  { value: "tr", label: "Türkçe" },
];

function fill(template: string, params?: TranslateParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

function dateFromDay(day: string): Date | null {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return null;
  return new Date(year, month - 1, date);
}

export interface Translator {
  language: Language;
  locale: string;
  t: (key: MessageKey, params?: TranslateParams) => string;
  /** Picks the singular key for exactly one, the plural key otherwise. `count` is passed as a param. */
  plural: (count: number, one: MessageKey, other: MessageKey, params?: TranslateParams) => string;
  number: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** Formats a `YYYY-MM-DD` calendar day in the interface language. */
  day: (day: string, options: Intl.DateTimeFormatOptions) => string;
  /** Formats an ISO timestamp in the interface language. */
  dateTime: (iso: string, options: Intl.DateTimeFormatOptions) => string;
  /** Translates a known English message from the server or a client library; unknown text passes through. */
  message: (text: string) => string;
}

export function createTranslator(language: Language): Translator {
  const catalog = catalogs[language];
  const locale = LOCALES[language];
  const t = (key: MessageKey, params?: TranslateParams) => fill(catalog[key] ?? en[key] ?? key, params);
  return {
    language,
    locale,
    t,
    plural: (count, one, other, params) => t(count === 1 ? one : other, { count, ...params }),
    number: (value, options) => new Intl.NumberFormat(locale, options).format(value),
    day: (day, options) => {
      const date = dateFromDay(day);
      return date ? date.toLocaleDateString(locale, options) : day;
    },
    dateTime: (iso, options) => {
      const date = new Date(iso);
      return Number.isNaN(date.valueOf()) ? iso : date.toLocaleString(locale, options);
    },
    message: (text) => {
      const found = lookupMessage(text);
      return found ? t(found.key, found.params) : text;
    },
  };
}

export function useI18n(): Translator {
  const language = useLanguage();
  return useMemo(() => createTranslator(language), [language]);
}

/** For code outside React, such as notifications. */
export function currentTranslator(): Translator {
  return createTranslator(getLanguage());
}

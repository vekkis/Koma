import { useCallback, useEffect, useState } from 'react';

import { en } from './locales/en';
import { fi } from './locales/fi';
import {
  type AppLanguage,
  DEFAULT_LANGUAGE,
  type EnMessages,
  type ExtractParams,
  isSupportedLanguage,
  type TranslationDictionary,
  type TranslationKey,
} from './types';

export {
  type AppLanguage,
  DEFAULT_LANGUAGE,
  isSupportedLanguage,
  SUPPORTED_LANGUAGES,
  type TranslationDictionary,
  type TranslationKey,
  type TranslationParams,
} from './types';

const dictionaries: Record<AppLanguage, TranslationDictionary> = {
  en,
  fi,
};

let currentLanguage: AppLanguage = DEFAULT_LANGUAGE;
let registeredLanguageSetter: ((language: AppLanguage) => void) | null = null;
const listeners = new Set<(language: AppLanguage) => void>();

export type TranslateArgs<K extends TranslationKey> =
  TranslationKey extends K
    ? [params?: Record<string, string | number>, language?: AppLanguage]
    : [ExtractParams<EnMessages[K]>] extends [never]
      ? [params?: Record<string, string | number>, language?: AppLanguage]
      : [
          params: Record<ExtractParams<EnMessages[K]>, string | number>,
          language?: AppLanguage,
        ];

export function getCurrentLanguage(): AppLanguage {
  return currentLanguage;
}

export function setI18nLanguage(language: unknown): void {
  const normalized = isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE;
  if (normalized === currentLanguage) {
    return;
  }
  currentLanguage = normalized;
  for (const listener of listeners) {
    listener(normalized);
  }
}

export function registerLanguageSetter(
  setter: (language: AppLanguage) => void
): void {
  registeredLanguageSetter = setter;
}

export function subscribeLanguage(
  listener: (language: AppLanguage) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function translate<K extends TranslationKey>(
  key: K,
  ...[params, language]: TranslateArgs<K>
): string {
  const resolvedLang =
    language !== undefined
      ? isSupportedLanguage(language)
        ? language
        : DEFAULT_LANGUAGE
      : currentLanguage;

  const template =
    dictionaries[resolvedLang][key] ?? dictionaries.en[key] ?? String(key);

  if (!params) {
    return template;
  }

  const paramRecord = params as Record<string, string | number>;

  return template.replace(
    /\{([a-zA-Z0-9_]+)\}/g,
    (match, paramName: string) => {
      if (Object.prototype.hasOwnProperty.call(paramRecord, paramName)) {
        const value = paramRecord[paramName];
        return value !== undefined && value !== null ? String(value) : match;
      }
      return match;
    }
  );
}

export const t = translate;

export function useTranslation() {
  const [language, setLangState] = useState<AppLanguage>(getCurrentLanguage);

  useEffect(() => {
    setLangState(getCurrentLanguage());
    return subscribeLanguage((next) => {
      setLangState(next);
    });
  }, []);

  const setLanguage = useCallback((next: AppLanguage) => {
    const normalized = isSupportedLanguage(next) ? next : DEFAULT_LANGUAGE;
    if (registeredLanguageSetter) {
      registeredLanguageSetter(normalized);
    } else {
      setI18nLanguage(normalized);
    }
  }, []);

  const boundT = useCallback(
    <K extends TranslationKey>(key: K, ...args: TranslateArgs<K>): string =>
      translate(key, ...args),
    // Re-bind when language changes so callers memoizing on `t` update cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [language]
  );

  return {
    language,
    setLanguage,
    t: boundT,
  };
}

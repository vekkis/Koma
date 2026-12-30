import type { en } from './locales/en';

export type AppLanguage = 'en' | 'fi';

export const DEFAULT_LANGUAGE: AppLanguage = 'en';

export const SUPPORTED_LANGUAGES: readonly AppLanguage[] = ['en', 'fi'] as const;

export function isSupportedLanguage(value: unknown): value is AppLanguage {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
  );
}

export type EnMessages = typeof en;
export type TranslationKey = keyof EnMessages;

export type ExtractParams<S extends string> =
  S extends `${string}{${infer Param}}${infer Rest}`
    ? Param | ExtractParams<Rest>
    : never;

export type TranslationParams<K extends TranslationKey> =
  [ExtractParams<EnMessages[K]>] extends [never]
    ? undefined
    : Record<ExtractParams<EnMessages[K]>, string | number>;

export type TranslationDictionary = {
  readonly [K in TranslationKey]: string;
};

export type AssertPlaceholderParity<
  Fi extends Record<TranslationKey, string>,
> = {
  readonly [K in TranslationKey]: [ExtractParams<EnMessages[K]>] extends [
    ExtractParams<Fi[K]>,
  ]
    ? [ExtractParams<Fi[K]>] extends [ExtractParams<EnMessages[K]>]
      ? Fi[K]
      : never
    : never;
};

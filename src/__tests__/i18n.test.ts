import { formatBytes } from '@/downloads/localFirst';
import {
  type AppLanguage,
  DEFAULT_LANGUAGE,
  getCurrentLanguage,
  isSupportedLanguage,
  setI18nLanguage,
  SUPPORTED_LANGUAGES,
  t,
  translate,
  useTranslation,
} from '@/i18n';
import { en } from '@/i18n/locales/en';
import { fi } from '@/i18n/locales/fi';

const mockReactHooks = {
  active: null as null | {
    states: unknown[];
    callbacks: Array<{ fn: unknown; deps: unknown[] | undefined }>;
    effects: Array<{
      create: () => void | (() => void);
      deps: unknown[] | undefined;
      cleanup?: () => void;
    }>;
    pendingEffects: number[];
  },
  stateIdx: 0,
  cbIdx: 0,
  effectIdx: 0,
  depsEqual(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  },
  useState(initial: unknown) {
    const state = this.active!;
    const idx = this.stateIdx++;
    if (!(idx in state.states)) {
      state.states[idx] =
        typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      state.states[idx] =
        typeof next === 'function'
          ? (next as (prev: unknown) => unknown)(state.states[idx])
          : next;
    };
    return [state.states[idx], setState];
  },
  useCallback(fn: unknown, deps?: unknown[]) {
    const state = this.active!;
    const idx = this.cbIdx++;
    const prev = state.callbacks[idx];
    if (prev && this.depsEqual(prev.deps, deps)) {
      return prev.fn;
    }
    state.callbacks[idx] = { fn, deps };
    return fn;
  },
  useEffect(create: () => void | (() => void), deps?: unknown[]) {
    const state = this.active!;
    const idx = this.effectIdx++;
    const prev = state.effects[idx];
    if (!prev || !this.depsEqual(prev.deps, deps)) {
      state.effects[idx] = { create, deps, cleanup: prev?.cleanup };
      state.pendingEffects.push(idx);
    }
  },
};

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (initial: unknown) => mockReactHooks.useState(initial),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockReactHooks.useCallback(fn, deps),
    useEffect: (create: () => void | (() => void), deps?: unknown[]) =>
      mockReactHooks.useEffect(create, deps),
  };
});

function createHookHarness() {
  const state = {
    states: [] as unknown[],
    callbacks: [] as Array<{ fn: unknown; deps: unknown[] | undefined }>,
    effects: [] as Array<{
      create: () => void | (() => void);
      deps: unknown[] | undefined;
      cleanup?: () => void;
    }>,
    pendingEffects: [] as number[],
  };

  return {
    render(): ReturnType<typeof useTranslation> {
      mockReactHooks.active = state;
      mockReactHooks.stateIdx = 0;
      mockReactHooks.cbIdx = 0;
      mockReactHooks.effectIdx = 0;
      return useTranslation();
    },
    flushEffects(): void {
      while (state.pendingEffects.length > 0) {
        const idx = state.pendingEffects.shift()!;
        const eff = state.effects[idx];
        eff.cleanup?.();
        const cleanup = eff.create();
        eff.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
      }
    },
    unmount(): void {
      for (const eff of state.effects) {
        eff.cleanup?.();
        eff.cleanup = undefined;
      }
    },
  };
}

function extractPlaceholders(template: string): string[] {
  const matches = [...template.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(
    (m) => m[1]
  );
  return [...new Set(matches)].sort();
}

describe('i18n core & locale parity', () => {
  beforeEach(() => {
    setI18nLanguage(DEFAULT_LANGUAGE);
  });

  afterEach(() => {
    setI18nLanguage(DEFAULT_LANGUAGE);
  });

  test('defaults to English', () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'fi']);
    expect(getCurrentLanguage()).toBe('en');
  });

  test('en and fi have 100% key parity, placeholder parity, non-empty values, and no Finnish characters in en', () => {
    const enKeys = Object.keys(en).sort();
    const fiKeys = Object.keys(fi).sort();

    expect(enKeys.length).toBeGreaterThan(0);
    expect(fiKeys).toEqual(enKeys);

    for (const key of enKeys as Array<keyof typeof en>) {
      const enVal = en[key];
      const fiVal = fi[key];

      expect(typeof enVal).toBe('string');
      expect(typeof fiVal).toBe('string');
      expect(enVal.trim().length).toBeGreaterThan(0);
      expect(fiVal.trim().length).toBeGreaterThan(0);

      expect(enVal).not.toMatch(/[äöåÄÖÅ]/);
      expect(extractPlaceholders(fiVal)).toEqual(extractPlaceholders(enVal));
    }
  });

  test('isSupportedLanguage validates supported codes strictly', () => {
    expect(isSupportedLanguage('en')).toBe(true);
    expect(isSupportedLanguage('fi')).toBe(true);

    for (const input of ['sv', 'EN', 'FI', '', null, undefined, 123, {}, ['en']]) {
      expect(isSupportedLanguage(input)).toBe(false);
    }
  });

  test('setI18nLanguage and translate fall back defensively to en on invalid inputs', () => {
    setI18nLanguage('fi');
    expect(getCurrentLanguage()).toBe('fi');
    expect(t('nav.settings')).toBe('Asetukset');

    setI18nLanguage('xx');
    expect(getCurrentLanguage()).toBe('en');
    expect(t('nav.settings')).toBe('Settings');

    setI18nLanguage('fi');
    setI18nLanguage(null);
    expect(getCurrentLanguage()).toBe('en');

    // Explicit invalid language override falls back to 'en' without changing active language
    setI18nLanguage('fi');
    expect(translate('common.pageShort', { page: 5 }, 'xx' as AppLanguage)).toBe(
      'p. 5'
    );
    expect(getCurrentLanguage()).toBe('fi');
  });

  test('translate interpolates placeholders cleanly across languages', () => {
    expect(translate('common.pageShort', { page: 7 }, 'en')).toBe('p. 7');
    expect(translate('common.pageShort', { page: 7 }, 'fi')).toBe('s. 7');

    expect(
      translate('common.pageProgress', { current: 3, total: 24 }, 'en')
    ).toBe('p. 3/24');
    expect(
      translate('common.pageProgress', { current: 3, total: 24 }, 'fi')
    ).toBe('s. 3/24');

    // Unprovided placeholders stay untouched rather than becoming "undefined"
    expect(
      translate('downloads.deleteBookMessage', {} as { title: string }, 'en')
    ).toBe('Remove "{title}" from device storage?');
  });
});

describe('formatBytes localization', () => {
  beforeEach(() => {
    setI18nLanguage(DEFAULT_LANGUAGE);
  });

  afterEach(() => {
    setI18nLanguage(DEFAULT_LANGUAGE);
  });

  test.each([
    [0, 'en', '0 MB'],
    [-10, 'en', '0 MB'],
    [Number.NaN, 'en', '0 MB'],
    [512, 'en', '512 B'],
    [1536, 'en', '2 KB'],
    [1.5 * 1024 * 1024, 'en', '1.5 MB'],
    [2.25 * 1024 * 1024 * 1024, 'en', '2.25 GB'],
    [0, 'fi', '0 Mt'],
    [-10, 'fi', '0 Mt'],
    [Number.NaN, 'fi', '0 Mt'],
    [512, 'fi', '512 t'],
    [1536, 'fi', '2 kt'],
    [1.5 * 1024 * 1024, 'fi', '1,5 Mt'],
    [2.25 * 1024 * 1024 * 1024, 'fi', '2,25 Gt'],
  ] as const)(
    'formats %p bytes in %s as %s',
    (bytes, lang, expected) => {
      expect(formatBytes(bytes, lang)).toBe(expected);
    }
  );

  test('uses active language by default and falls back to en for invalid language', () => {
    setI18nLanguage('fi');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2,5 Mt');

    setI18nLanguage('en');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatBytes(2.5 * 1024 * 1024, 'xx' as AppLanguage)).toBe('2.5 MB');
  });
});

describe('useTranslation hook', () => {
  beforeEach(() => {
    setI18nLanguage(DEFAULT_LANGUAGE);
  });

  afterEach(() => {
    setI18nLanguage(DEFAULT_LANGUAGE);
  });

  test('reactively switches language and stops updating after unmount', () => {
    const harness = createHookHarness();
    const initial = harness.render();
    harness.flushEffects();

    expect(initial.language).toBe('en');
    expect(initial.t('nav.home')).toBe('Home');

    initial.setLanguage('fi');
    expect(getCurrentLanguage()).toBe('fi');

    const updated = harness.render();
    expect(updated.language).toBe('fi');
    expect(updated.t('nav.home')).toBe('Etusivu');
    expect(updated.t).not.toBe(initial.t);

    // Unmount removes subscription so subsequent language changes do not mutate state
    harness.unmount();
    setI18nLanguage('en');
    const afterUnmount = harness.render();
    expect(afterUnmount.language).toBe('fi');
  });

  test('syncs on mount if language changed between initial render and effect', () => {
    const harness = createHookHarness();
    const firstRender = harness.render();
    expect(firstRender.language).toBe('en');

    // Language changes before useEffect runs
    setI18nLanguage('fi');

    // Effect synchronizes state with getCurrentLanguage()
    harness.flushEffects();
    const syncedRender = harness.render();
    expect(syncedRender.language).toBe('fi');
    expect(syncedRender.t('nav.settings')).toBe('Asetukset');

    harness.unmount();
  });
});

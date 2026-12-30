import React from 'react';

type EffectRecord = {
  deps: unknown[] | undefined;
  fn: () => void | (() => void);
  cleanup: (() => void) | undefined;
};

type HookSlot =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; ref: { current: unknown } }
  | { kind: 'memo'; value: unknown; deps: unknown[] | undefined }
  | { kind: 'effect'; record: EffectRecord };

interface MountedInstance {
  slots: HookSlot[];
  hookCursor: number;
  isRendering: boolean;
  needsRerender: boolean;
  pendingEffects: Array<{ slot: Extract<HookSlot, { kind: 'effect' }> }>;
  renderFn: () => void;
}

const mockHarnessState: { active: MountedInstance | null } = { active: null };

function mockDepsEqual(prev?: unknown[], next?: unknown[]): boolean {
  if (!prev || !next || prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return false;
  }
  return true;
}

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  const getSlot = <T extends HookSlot>(init: () => T): T => {
    const inst = mockHarnessState.active;
    if (!inst) return init();
    const idx = inst.hookCursor++;
    if (idx >= inst.slots.length) {
      const created = init();
      inst.slots.push(created);
      return created;
    }
    return inst.slots[idx] as T;
  };
  return {
    ...actual,
    useState: (initial: unknown) => {
      const inst = mockHarnessState.active;
      const slot = getSlot(() => ({
        kind: 'state',
        value:
          typeof initial === 'function'
            ? (initial as CallableFunction)()
            : initial,
      }));
      const setState = (updater: unknown) => {
        const nextVal =
          typeof updater === 'function'
            ? (updater as CallableFunction)(slot.value)
            : updater;
        if (!Object.is(slot.value, nextVal)) {
          slot.value = nextVal;
          if (inst) {
            if (inst.isRendering) {
              inst.needsRerender = true;
            } else {
              inst.renderFn();
            }
          }
        }
      };
      return [slot.value, setState];
    },
    useRef: (initial: unknown) => {
      const slot = getSlot(() => ({ kind: 'ref', ref: { current: initial } }));
      return slot.ref;
    },
    useMemo: (factory: () => unknown, deps?: unknown[]) => {
      const slot = getSlot(() => ({ kind: 'memo', value: factory(), deps }));
      if (!deps || !mockDepsEqual(slot.deps, deps)) {
        slot.value = factory();
        slot.deps = deps;
      }
      return slot.value;
    },
    useCallback: (fn: unknown, deps?: unknown[]) => {
      const slot = getSlot(() => ({ kind: 'memo', value: fn, deps }));
      if (!deps || !mockDepsEqual(slot.deps, deps)) {
        slot.value = fn;
        slot.deps = deps;
      }
      return slot.value;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const inst = mockHarnessState.active;
      const slot = getSlot<Extract<HookSlot, { kind: 'effect' }>>(() => ({
        kind: 'effect',
        record: { deps: undefined, fn, cleanup: undefined },
      }));
      const shouldRun =
        !slot.record.deps || !deps || !mockDepsEqual(slot.record.deps, deps);
      if (shouldRun && inst) {
        slot.record.fn = fn;
        slot.record.deps = deps;
        inst.pendingEffects.push({ slot });
      }
    },
    useSyncExternalStore: (
      _subscribe: (onChange: () => void) => () => void,
      getSnapshot: () => unknown
    ) => getSnapshot(),
    useDebugValue: () => undefined,
  };
});

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
    require('react').createElement('GestureHandlerRootView', null, children),
}));
jest.mock('react-native-safe-area-context', () => {
  const mockReact = require('react');
  return {
    SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
      mockReact.createElement('SafeAreaProvider', null, children),
    useSafeAreaInsets: () => ({ top: 20, right: 0, bottom: 24, left: 0 }),
  };
});

jest.mock('expo-router', () => ({
  Stack: Object.assign(
    ({ children }: { children?: React.ReactNode }) =>
      require('react').createElement('Stack', null, children),
    { Screen: 'StackScreen' }
  ),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn() }),
  useSegments: () => ['(tabs)'],
}));

jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: jest.fn(() => () => undefined),
}));

jest.mock('@/auth/authStore', () => {
  const state = {
    isHydrated: true,
    credentials: {
      serverUrl: 'https://komga.example.com',
      authType: 'apiKey',
      apiKey: 'test-key',
    },
    hydrate: jest.fn(async () => undefined),
  };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  hook.getState = () => state;
  return { useAuthStore: hook };
});

jest.mock('@/downloads/downloadService', () => ({
  downloadManager: {
    hydrate: jest.fn(async () => undefined),
    retryAllFailed: jest.fn(async () => undefined),
  },
}));

jest.mock('@/sync/syncService', () => ({
  queryClient: {
    invalidateQueries: jest.fn(async () => undefined),
    mount: jest.fn(),
    unmount: jest.fn(),
    getDefaultOptions: jest.fn(() => ({})),
  },
  progressSyncManager: {
    hydrate: jest.fn(async () => undefined),
    flushAllPending: jest.fn(async () => undefined),
    setOfflineState: jest.fn(),
  },
}));

function collectTexts(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    const s = String(node).trim();
    if (s) out.push(s);
    return out;
  }
  if (Array.isArray(node)) {
    for (const c of node) collectTexts(c, out);
    return out;
  }
  if (typeof node === 'object') {
    const el = node as { type?: unknown; props?: Record<string, unknown> };
    if (
      typeof el.type === 'function' &&
      !(el.type as { prototype?: { isReactComponent?: unknown } }).prototype
        ?.isReactComponent
    ) {
      const rendered = (el.type as (p: Record<string, unknown>) => unknown)(
        el.props ?? {}
      );
      collectTexts(rendered, out);
      return out;
    }
    if (el.props) {
      if (typeof el.props.label === 'string') out.push(el.props.label);
      if (el.props.children !== undefined) collectTexts(el.props.children, out);
    }
  }
  return out;
}

function renderRootLayout(): { collected: string[]; unmount: () => void } {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const RootLayout = require('@/app/_layout').default;
  const inst: MountedInstance = {
    slots: [],
    hookCursor: 0,
    isRendering: false,
    needsRerender: false,
    pendingEffects: [],
    renderFn: () => {},
  };
  let collected: string[] = [];
  const run = () => {
    mockHarnessState.active = inst;
    inst.hookCursor = 0;
    inst.isRendering = true;
    try {
      const tree = React.createElement(RootLayout);
      collected = collectTexts(tree);
    } finally {
      inst.isRendering = false;
      mockHarnessState.active = null;
    }
    while (inst.pendingEffects.length > 0) {
      const { slot } = inst.pendingEffects.shift()!;
      slot.record.cleanup?.();
      const cleanup = slot.record.fn();
      slot.record.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
    if (inst.needsRerender) {
      inst.needsRerender = false;
      run();
    }
  };
  inst.renderFn = run;
  run();
  return {
    get collected() {
      return collected;
    },
    unmount: () => {
      for (const s of inst.slots) {
        if (s.kind === 'effect') s.record.cleanup?.();
      }
    },
  };
}

describe('settingsStore & RootLayout cold-start hydration resilience', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  test('renders past Starting screen and activates fi when AsyncStorage contains valid fi settings', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const storage = require('@react-native-async-storage/async-storage').default;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const i18n = require('@/i18n');
    storage.getItem.mockResolvedValueOnce(
      JSON.stringify({ state: { language: 'fi' }, version: 0 })
    );

    const mounted = renderRootLayout();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mounted.collected).not.toContain('Starting sivu…');
    expect(mounted.collected).not.toContain('Käynnistetään sivua…');
    expect(i18n.getCurrentLanguage()).toBe('fi');
    mounted.unmount();
  });

  test.each(['{corrupt-json', 'null', '[]', '123', '"bad"', '{"state":"bad"}'])(
    'does not deadlock RootLayout on Starting screen when AsyncStorage contains %s',
    async (rawValue) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const storage = require('@react-native-async-storage/async-storage').default;
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const i18n = require('@/i18n');
      storage.getItem.mockResolvedValueOnce(rawValue);

      const mounted = renderRootLayout();
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(mounted.collected).not.toContain('Starting sivu…');
      expect(i18n.getCurrentLanguage()).toBe('en');
      mounted.unmount();
    }
  );

  test('does not deadlock RootLayout on Starting screen when AsyncStorage.getItem rejects', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const storage = require('@react-native-async-storage/async-storage').default;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const i18n = require('@/i18n');
    storage.getItem.mockRejectedValueOnce(new Error('SQLite read failed'));

    const mounted = renderRootLayout();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mounted.collected).not.toContain('Starting sivu…');
    expect(i18n.getCurrentLanguage()).toBe('en');
    mounted.unmount();
  });
});

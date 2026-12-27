const mockHookRunner = {
  active: {
    refs: [] as Array<{ current: unknown }>,
    states: [] as unknown[],
    memos: [] as Array<{ value: unknown; deps: unknown[] | undefined }>,
    callbacks: [] as Array<{ fn: unknown; deps: unknown[] | undefined }>,
    effects: [] as Array<{
      fn: () => void | (() => void);
      deps: unknown[] | undefined;
      cleanup?: () => void;
    }>,
  },
  refIdx: 0,
  stateIdx: 0,
  memoIdx: 0,
  cbIdx: 0,
  effectIdx: 0,
  depsEqual(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  },
  useRef(initial: unknown) {
    const idx = this.refIdx++;
    if (!this.active.refs[idx]) {
      this.active.refs[idx] = { current: initial };
    }
    return this.active.refs[idx];
  },
  useState(initial: unknown) {
    const idx = this.stateIdx++;
    if (!(idx in this.active.states)) {
      this.active.states[idx] =
        typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const activeState = this.active;
    const setState = (next: unknown) => {
      activeState.states[idx] =
        typeof next === 'function'
          ? (next as (val: unknown) => unknown)(activeState.states[idx])
          : next;
    };
    return [this.active.states[idx], setState];
  },
  useMemo(factory: () => unknown, deps?: unknown[]) {
    const idx = this.memoIdx++;
    const prev = this.active.memos[idx];
    if (prev && this.depsEqual(prev.deps, deps)) {
      return prev.value;
    }
    const value = factory();
    this.active.memos[idx] = { value, deps };
    return value;
  },
  useCallback(fn: unknown, deps?: unknown[]) {
    const idx = this.cbIdx++;
    const prev = this.active.callbacks[idx];
    if (prev && this.depsEqual(prev.deps, deps)) {
      return prev.fn;
    }
    this.active.callbacks[idx] = { fn, deps };
    return fn;
  },
  useEffect(fn: () => void | (() => void), deps?: unknown[]) {
    const idx = this.effectIdx++;
    const prev = this.active.effects[idx];
    if (!prev || !this.depsEqual(prev.deps, deps)) {
      prev?.cleanup?.();
      this.active.effects[idx] = { fn, deps };
    } else {
      this.active.effects[idx] = {
        fn: () => undefined,
        deps,
        cleanup: prev.cleanup,
      };
    }
  },
  useImperativeHandle(
    ref: { current: unknown } | ((v: unknown) => void) | null | undefined,
    init: () => unknown
  ) {
    const value = init();
    if (typeof ref === 'function') {
      ref(value);
    } else if (ref && typeof ref === 'object') {
      ref.current = value;
    }
  },
};

type HookState = typeof mockHookRunner.active;

function createHookState(): HookState {
  return { refs: [], states: [], memos: [], callbacks: [], effects: [] };
}

function renderWithHooks<T>(state: HookState, fn: () => T): T {
  mockHookRunner.active = state;
  mockHookRunner.refIdx = 0;
  mockHookRunner.stateIdx = 0;
  mockHookRunner.memoIdx = 0;
  mockHookRunner.cbIdx = 0;
  mockHookRunner.effectIdx = 0;
  const result = fn();
  for (const eff of state.effects) {
    if (eff) {
      const cleanup = eff.fn();
      eff.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
  }
  return result;
}

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useRef: (initial: unknown) => mockHookRunner.useRef(initial),
    useState: (initial: unknown) => mockHookRunner.useState(initial),
    useMemo: (factory: () => unknown, deps?: unknown[]) =>
      mockHookRunner.useMemo(factory, deps),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHookRunner.useCallback(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHookRunner.useEffect(fn, deps),
    useImperativeHandle: (
      ref: { current: unknown } | ((v: unknown) => void) | null | undefined,
      init: () => unknown
    ) => mockHookRunner.useImperativeHandle(ref, init),
  };
});

jest.mock('expo-image', () => ({
  Image: 'ExpoImage',
}));

import React from 'react';
import { FlatList, Pressable } from 'react-native';

import type { BookDto, PageDto } from '@/api/types';
import {
  ContinuousReader,
  type ContinuousReaderHandle,
  type ContinuousReaderProps,
} from '@/reader/components/ContinuousReader';
import {
  WebtoonReader,
  type WebtoonReaderHandle,
} from '@/reader/components/WebtoonReader';
import type { ContinuousBookSegment } from '@/reader/continuousStream';

function makeBook(id: string, number: number, pagesCount = 3): BookDto {
  return {
    id,
    seriesId: 'series-1',
    seriesTitle: 'Testisarja',
    libraryId: 'lib-1',
    name: `Osa ${number}`,
    url: `/books/${id}`,
    number,
    created: '2026-01-01T00:00:00Z',
    lastModified: '2026-01-01T00:00:00Z',
    fileLastModified: '2026-01-01T00:00:00Z',
    sizeBytes: 1000,
    size: '1 KB',
    media: {
      status: 'READY',
      mediaType: 'application/zip',
      pagesCount,
      comment: '',
    },
    metadata: {
      title: `Kirja ${number}`,
      summary: '',
      number: String(number),
      numberSort: number,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress: null,
  };
}

function makePages(
  count: number,
  width: number | null = 1000,
  height: number | null = 1500
): PageDto[] {
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    fileName: `${String(idx + 1).padStart(3, '0')}.jpg`,
    mediaType: 'image/jpeg',
    width,
    height,
  }));
}

function makeSegment(
  id: string,
  num: number,
  pages: PageDto[]
): ContinuousBookSegment {
  return {
    book: makeBook(id, num, pages.length),
    pages,
    downloadedBook: null,
  };
}

function collectElements(
  node: React.ReactNode,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
  acc: Array<React.ReactElement<Record<string, unknown>>> = []
): Array<React.ReactElement<Record<string, unknown>>> {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectElements(child, predicate, acc);
    }
    return acc;
  }
  if (!React.isValidElement(node)) return acc;
  const el = node as React.ReactElement<Record<string, unknown>>;
  if (predicate(el)) {
    acc.push(el);
  }
  const children = el.props?.children as React.ReactNode;
  if (children !== undefined) {
    collectElements(children, predicate, acc);
  }
  return acc;
}

function collectText(node: React.ReactNode, out: string[] = []): string[] {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectText(child, out);
    }
    return out;
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<{ children?: React.ReactNode }>;
    if (el.props?.children !== undefined) {
      collectText(el.props.children, out);
    }
  }
  return out;
}

function renderMemoElement(
  el: React.ReactElement<Record<string, unknown>>
): React.ReactNode {
  const memoState = createHookState();
  const typeObj = el.type as { type?: (props: Record<string, unknown>) => React.ReactNode };
  const fn =
    typeof el.type === 'function'
      ? (el.type as (props: Record<string, unknown>) => React.ReactNode)
      : typeObj?.type;
  if (!fn) return el;
  return renderWithHooks(memoState, () => fn(el.props));
}

function invokeForwardRef<P, H>(
  component: unknown,
  props: P,
  ref: React.RefObject<H | null>
): React.ReactNode {
  const renderFn = (
    component as {
      render: (p: P, r: React.RefObject<H | null>) => React.ReactNode;
    }
  ).render;
  return renderFn(props, ref);
}

describe('WebtoonReader landscape tap coordinates & stable viewability', () => {
  test('computes viewport-relative tap coordinates via measureInWindow and keeps onViewableItemsChanged stable', () => {
    const state = createHookState();
    const ref = { current: null } as React.RefObject<WebtoonReaderHandle | null>;
    const pages = makePages(3, 1000, 1500);
    const onPageChange1 = jest.fn();
    const onPageChange2 = jest.fn();
    const onTap = jest.fn();

    const tree1 = renderWithHooks(state, () =>
      invokeForwardRef(
        WebtoonReader,
        {
          client: null,
          bookId: 'b1',
          pages,
          initialPage: 1,
          width: 780,
          height: 390,
          isDarkTheme: true,
          onPageChange: onPageChange1,
          onTap,
        },
        ref
      )
    );

    // Bind mock measureInWindow onto container ref (slot 0)
    const containerRef = state.refs[0] as {
      current: { measureInWindow?: (cb: (x: number, y: number) => void) => void } | null;
    };
    containerRef.current = {
      measureInWindow: (cb) => cb(48, 24),
    };

    const flatList1 = collectElements(
      tree1,
      (el) => el.type === FlatList
    )[0];
    expect(flatList1).toBeDefined();
    expect(flatList1.props.style).toEqual({ width: 780, height: 390 });

    const renderItem = flatList1.props.renderItem as (info: {
      item: PageDto;
      index: number;
    }) => React.ReactElement<Record<string, unknown>>;
    const rowEl = renderMemoElement(renderItem({ item: pages[1], index: 1 }));
    const rowPressable = collectElements(
      rowEl,
      (el) => el.type === Pressable
    )[0];

    // Simulate tap at screen pageX=148, pageY=224 -> viewport-relative (100, 200)
    (rowPressable.props.onPress as (e: unknown) => void)({
      nativeEvent: { pageX: 148, pageY: 224, locationX: 999, locationY: 999 },
    });
    expect(onTap).toHaveBeenCalledWith(100, 200);

    // Re-render with a new onPageChange callback identity -> onViewableItemsChanged stays ===
    const tree2 = renderWithHooks(state, () =>
      invokeForwardRef(
        WebtoonReader,
        {
          client: null,
          bookId: 'b1',
          pages,
          initialPage: 1,
          width: 780,
          height: 390,
          isDarkTheme: true,
          onPageChange: onPageChange2,
          onTap,
        },
        ref
      )
    );
    const flatList2 = collectElements(
      tree2,
      (el) => el.type === FlatList
    )[0];
    expect(flatList2.props.onViewableItemsChanged).toBe(
      flatList1.props.onViewableItemsChanged
    );

    // Triggering the stable callback invokes the latest onPageChange2
    (
      flatList2.props.onViewableItemsChanged as (info: {
        viewableItems: Array<{ item: PageDto; index: number; isViewable: boolean }>;
      }) => void
    )({
      viewableItems: [{ item: pages[2], index: 2, isViewable: true }],
    });
    expect(onPageChange1).not.toHaveBeenCalled();
    expect(onPageChange2).toHaveBeenCalledWith(3);
  });
});

describe('ContinuousReader', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = jest.fn();
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  function renderContinuous(
    state: HookState,
    props: ContinuousReaderProps,
    ref: React.RefObject<ContinuousReaderHandle | null>
  ) {
    return renderWithHooks(state, () =>
      invokeForwardRef(ContinuousReader, props, ref)
    );
  }

  test('renders virtualized FlatList, ExpoImage recyclingKey/contentFit, and Finnish divider & footers', () => {
    const segA = makeSegment('b1', 1, makePages(2, 1000, 1500));
    const segB = makeSegment('b2', 2, makePages(2, 1000, 1500));

    const state = createHookState();
    const ref = { current: null } as React.RefObject<ContinuousReaderHandle | null>;

    const tree = renderContinuous(
      state,
      {
        serverUrl: 'https://komga.example',
        authHeaders: { Authorization: 'Bearer tok' },
        segments: [segA, segB],
        initialBookId: 'b1',
        initialPage: 1,
        width: 400,
        height: 800,
        direction: 'LTR',
        isDarkTheme: true,
        isReadlist: false,
        hasNextBook: false,
        isLoadingNext: false,
        nextBookError: null,
        onPositionChange: jest.fn(),
        onTap: jest.fn(),
      },
      ref
    );

    const flatList = collectElements(tree, (el) => el.type === FlatList)[0];
    expect(flatList).toBeDefined();
    expect(flatList.props.removeClippedSubviews).toBe(true);
    expect(flatList.props.showsVerticalScrollIndicator).toBe(false);
    expect(flatList.props.initialScrollIndex).toBe(0);

    const data = flatList.props.data as Array<{ key: string; kind: string }>;
    expect(data.map((d) => d.kind)).toEqual([
      'page',
      'page',
      'divider',
      'page',
      'page',
      'end',
    ]);

    const getItemLayout = flatList.props.getItemLayout as (
      d: unknown,
      idx: number
    ) => { length: number; offset: number; index: number };
    expect(getItemLayout(data, 0)).toEqual({ length: 600, offset: 0, index: 0 });
    expect(getItemLayout(data, 2)).toEqual({ length: 76, offset: 1200, index: 2 });
    expect(getItemLayout(data, 3)).toEqual({ length: 600, offset: 1276, index: 3 });

    const renderItem = flatList.props.renderItem as (info: {
      item: (typeof data)[number];
      index: number;
    }) => React.ReactElement<Record<string, unknown>>;

    // Page row checks
    const pageNode = renderMemoElement(renderItem({ item: data[0], index: 0 }));
    const img = collectElements(
      pageNode,
      (el) => el.type === 'ExpoImage'
    )[0];
    expect(img.props.contentFit).toBe('contain');
    expect(img.props.recyclingKey).toBe('b1-1');
    expect(img.props.source).toEqual({
      uri: 'https://komga.example/api/v1/books/b1/pages/1',
      headers: { Authorization: 'Bearer tok' },
    });

    // Divider row checks (Finnish label)
    const dividerNode = renderMemoElement(
      renderItem({ item: data[2], index: 2 })
    );
    const dividerTexts = collectText(dividerNode);
    expect(dividerTexts).toContain('Seuraava kirja');
    expect(dividerTexts).toContain('Kirja 2');

    // End-of-series footer
    const endNode = renderMemoElement(renderItem({ item: data[5], index: 5 }));
    expect(collectText(endNode)).toContain('Sarjan loppu — ei seuraavaa kirjaa');

    // Loading footer
    const loadingTree = renderContinuous(
      createHookState(),
      {
        segments: [segA],
        initialBookId: 'b1',
        initialPage: 1,
        width: 400,
        height: 800,
        isDarkTheme: true,
        isReadlist: false,
        hasNextBook: true,
        isLoadingNext: true,
        onPositionChange: jest.fn(),
        onTap: jest.fn(),
      },
      { current: null }
    );
    const loadingList = collectElements(
      loadingTree,
      (el) => el.type === FlatList
    )[0];
    const loadingData = loadingList.props.data as Array<{ kind: string }>;
    const loadingRender = loadingList.props.renderItem as (info: {
      item: (typeof loadingData)[number];
      index: number;
    }) => React.ReactElement<Record<string, unknown>>;
    const loadingFooter = renderMemoElement(
      loadingRender({ item: loadingData[2], index: 2 })
    );
    expect(collectText(loadingFooter)).toContain('Ladataan seuraavaa kirjaa…');

    // Error footer + retry button + readlist end footer
    const onRetryNextBook = jest.fn();
    const onTapError = jest.fn();
    const errorTree = renderContinuous(
      createHookState(),
      {
        segments: [segA],
        initialBookId: 'b1',
        initialPage: 1,
        width: 400,
        height: 800,
        isDarkTheme: true,
        isReadlist: true,
        hasNextBook: true,
        isLoadingNext: false,
        nextBookError: 'Verkkovirhe',
        onRetryNextBook,
        onPositionChange: jest.fn(),
        onTap: onTapError,
      },
      { current: null }
    );
    const errorList = collectElements(
      errorTree,
      (el) => el.type === FlatList
    )[0];
    const errorData = errorList.props.data as Array<{ kind: string }>;
    const errorRender = errorList.props.renderItem as (info: {
      item: (typeof errorData)[number];
      index: number;
    }) => React.ReactElement<Record<string, unknown>>;
    const errorFooter = renderMemoElement(
      errorRender({ item: errorData[2], index: 2 })
    );
    expect(collectText(errorFooter)).toContain('Seuraavaa kirjaa ei voitu ladata.');
    expect(collectText(errorFooter)).toContain('Yritä uudelleen');

    const retryPressables = collectElements(
      errorFooter,
      (el) =>
        el.type === Pressable &&
        collectText(el).includes('Yritä uudelleen')
    );
    const retryPressable = retryPressables[retryPressables.length - 1];
    const stopPropagation = jest.fn();
    (retryPressable.props.onPress as (e: unknown) => void)({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalled();
    expect(onRetryNextBook).toHaveBeenCalledTimes(1);
    expect(onTapError).not.toHaveBeenCalled();

    const readlistEndTree = renderContinuous(
      createHookState(),
      {
        segments: [segA],
        initialBookId: 'b1',
        initialPage: 1,
        width: 400,
        height: 800,
        isDarkTheme: true,
        isReadlist: true,
        hasNextBook: false,
        onPositionChange: jest.fn(),
        onTap: jest.fn(),
      },
      { current: null }
    );
    const readlistEndList = collectElements(
      readlistEndTree,
      (el) => el.type === FlatList
    )[0];
    const readlistData = readlistEndList.props.data as Array<{ kind: string }>;
    const readlistRender = readlistEndList.props.renderItem as (info: {
      item: (typeof readlistData)[number];
      index: number;
    }) => React.ReactElement<Record<string, unknown>>;
    const readlistFooter = renderMemoElement(
      readlistRender({ item: readlistData[2], index: 2 })
    );
    expect(collectText(readlistFooter)).toContain(
      'Lukulistan loppu — ei seuraavaa kirjaa'
    );
  });

  test('translates taps via measureInWindow, tracks multi-book position stably, handles imperative ref, appends segments without jumping, and realigns on rotation', () => {
    const segA = makeSegment('b1', 1, makePages(3, 1000, 1500));
    const segB = makeSegment('b2', 2, makePages(3, 1000, 1500));

    const state = createHookState();
    const ref = { current: null } as React.RefObject<ContinuousReaderHandle | null>;
    const onPos1 = jest.fn();
    const onPos2 = jest.fn();
    const onTap = jest.fn();

    const tree1 = renderContinuous(
      state,
      {
        segments: [segA],
        initialBookId: 'b1',
        initialPage: 2,
        width: 400,
        height: 800,
        isDarkTheme: true,
        hasNextBook: true,
        onPositionChange: onPos1,
        onTap,
      },
      ref
    );

    // Attach mock containerRef.measureInWindow (slot 0) and listRef (slot 2)
    const containerRef = state.refs[0] as {
      current: { measureInWindow?: (cb: (x: number, y: number) => void) => void } | null;
    };
    containerRef.current = {
      measureInWindow: (cb) => cb(36, 20),
    };
    const scrollToOffsetMock = jest.fn();
    const listRef = state.refs[2] as {
      current: { scrollToOffset: jest.Mock } | null;
    };
    listRef.current = { scrollToOffset: scrollToOffsetMock };

    const flatList1 = collectElements(tree1, (el) => el.type === FlatList)[0];
    expect(flatList1.props.initialScrollIndex).toBe(1);

    // Tap translation
    const data1 = flatList1.props.data as Array<{ key: string; kind: string }>;
    const renderItem1 = flatList1.props.renderItem as (info: {
      item: (typeof data1)[number];
      index: number;
    }) => React.ReactElement<Record<string, unknown>>;
    const rowNode = renderMemoElement(renderItem1({ item: data1[1], index: 1 }));
    const rowPressable = collectElements(
      rowNode,
      (el) => el.type === Pressable
    )[0];
    (rowPressable.props.onPress as (e: unknown) => void)({
      nativeEvent: { pageX: 736, pageY: 420 },
    });
    expect(onTap).toHaveBeenCalledWith({ x: 700, y: 400 });

    // Append segB and replace onPositionChange callback -> NO scroll jump, and same onViewableItemsChanged identity
    const tree2 = renderContinuous(
      state,
      {
        segments: [segA, segB],
        initialBookId: 'b1',
        initialPage: 2,
        width: 400,
        height: 800,
        isDarkTheme: true,
        hasNextBook: false,
        onPositionChange: onPos2,
        onTap,
      },
      ref
    );

    expect(scrollToOffsetMock).not.toHaveBeenCalled();

    const flatList2 = collectElements(tree2, (el) => el.type === FlatList)[0];
    expect(flatList2.props.onViewableItemsChanged).toBe(
      flatList1.props.onViewableItemsChanged
    );
    expect(flatList2.props.initialScrollIndex).toBe(1);

    // Cross into Book B page 1 via viewability
    const data2 = flatList2.props.data as Array<Record<string, unknown>>;
    const onViewable = flatList2.props.onViewableItemsChanged as (info: {
      viewableItems: Array<{ item: unknown; index: number; isViewable: boolean }>;
    }) => void;
    onViewable({
      viewableItems: [
        { item: data2[3], index: 3, isViewable: true }, // divider
        { item: data2[4], index: 4, isViewable: true }, // b2 page 1
      ],
    });
    expect(onPos1).not.toHaveBeenCalled();
    expect(onPos2).toHaveBeenCalledWith({ bookId: 'b2', pageNumber: 1 });

    // Scroll back into Book A page 3
    onViewable({
      viewableItems: [{ item: data2[2], index: 2, isViewable: true }],
    });
    expect(onPos2).toHaveBeenLastCalledWith({ bookId: 'b1', pageNumber: 3 });

    // Imperative handle: goToBookPage('b2', 2) -> offset = 3*600 + 76 + 600 = 2476
    ref.current?.goToBookPage('b2', 2, false);
    expect(scrollToOffsetMock).toHaveBeenLastCalledWith({
      offset: 2476,
      animated: false,
    });
    expect(onPos2).toHaveBeenLastCalledWith({ bookId: 'b2', pageNumber: 2 });

    // Imperative handle: scrollBy(300)
    ref.current?.scrollBy(300);
    expect(scrollToOffsetMock).toHaveBeenLastCalledWith({
      offset: 2776,
      animated: true,
    });

    // Rotation (width: 400 -> 800, height: 800 -> 400) realigns to active (b2, page 2)
    // In landscape (800x400), each portrait page height is capped to viewport height (400px) -> b2 page 2 offset = 3*400 + 76 + 400 = 1676
    scrollToOffsetMock.mockClear();
    renderContinuous(
      state,
      {
        segments: [segA, segB],
        initialBookId: 'b1',
        initialPage: 2,
        width: 800,
        height: 400,
        isDarkTheme: true,
        hasNextBook: false,
        onPositionChange: onPos2,
        onTap,
      },
      ref
    );
    expect(scrollToOffsetMock).toHaveBeenCalledWith({
      offset: 1676,
      animated: false,
    });
  });

  test('latches initialScrollIndex only once segments populate and resets when initialBookId changes', () => {
    const segB1 = makeSegment('b1', 1, makePages(10, 1000, 1500));
    const segB2 = makeSegment('b2', 2, makePages(6, 1000, 1500));
    const state = createHookState();
    const ref = { current: null } as React.RefObject<ContinuousReaderHandle | null>;

    // Render 1: empty segments -> FlatList is not mounted yet, latch stays uninitialized
    const emptyTree = renderContinuous(
      state,
      {
        segments: [],
        initialBookId: 'b1',
        initialPage: 6,
        width: 400,
        height: 800,
        isDarkTheme: true,
        hasNextBook: false,
        onPositionChange: jest.fn(),
        onTap: jest.fn(),
      },
      ref
    );
    expect(collectElements(emptyTree, (el) => el.type === FlatList)).toHaveLength(0);

    // Render 2: segments populate -> latches initialScrollIndex to 5 (page 6)
    const populatedTree = renderContinuous(
      state,
      {
        segments: [segB1],
        initialBookId: 'b1',
        initialPage: 6,
        width: 400,
        height: 800,
        isDarkTheme: true,
        hasNextBook: false,
        onPositionChange: jest.fn(),
        onTap: jest.fn(),
      },
      ref
    );
    const flatList = collectElements(
      populatedTree,
      (el) => el.type === FlatList
    )[0];
    expect(flatList.props.initialScrollIndex).toBe(5);

    // Render 3: switching initialBookId resets latch for the new book
    const book2Tree = renderContinuous(
      state,
      {
        segments: [segB2],
        initialBookId: 'b2',
        initialPage: 4,
        width: 400,
        height: 800,
        isDarkTheme: true,
        hasNextBook: false,
        onPositionChange: jest.fn(),
        onTap: jest.fn(),
      },
      ref
    );
    const flatList2 = collectElements(
      book2Tree,
      (el) => el.type === FlatList
    )[0];
    expect(flatList2.props.initialScrollIndex).toBe(3);
  });
});

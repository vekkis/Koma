import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type { ReadStatus } from '@/api/types';
import { useAuthStore } from '@/auth/authStore';

export function useKomgaClient() {
  return useAuthStore((state) => state.client);
}

export function useLibraries() {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['libraries', client?.baseUrl],
    queryFn: () => client!.getLibraries(),
    enabled: Boolean(client),
    staleTime: 5 * 60_000,
  });
}

export function useKeepReading(size = 20) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['keepReading', client?.baseUrl, size],
    queryFn: () => client!.getKeepReading(0, size),
    enabled: Boolean(client),
    staleTime: 15_000,
  });
}

export function useOnDeck(size = 20) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['onDeck', client?.baseUrl, size],
    queryFn: () => client!.getOnDeck(0, size),
    enabled: Boolean(client),
    staleTime: 30_000,
  });
}

export function useLatestBooks(size = 20) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['latestBooks', client?.baseUrl, size],
    queryFn: () => client!.getLatestBooks(0, size),
    enabled: Boolean(client),
    staleTime: 60_000,
  });
}

export function useInfiniteSeries(params: {
  libraryId?: string;
  readStatus?: ReadStatus[];
  sort: string;
  size?: number;
}) {
  const client = useKomgaClient();
  const pageSize = params.size ?? 30;
  return useInfiniteQuery({
    queryKey: ['series', client?.baseUrl, params.libraryId ?? 'all', params.readStatus ?? [], params.sort],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      client!.getSeriesList({
        libraryId: params.libraryId,
        readStatus: params.readStatus,
        sort: params.sort,
        page: pageParam,
        size: pageSize,
      }),
    getNextPageParam: (lastPage) => (lastPage.last ? undefined : lastPage.number + 1),
    enabled: Boolean(client),
  });
}

export function useSeries(seriesId: string | undefined) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['seriesDetail', client?.baseUrl, seriesId],
    queryFn: () => client!.getSeries(seriesId!),
    enabled: Boolean(client && seriesId),
  });
}

export function useSeriesBooks(seriesId: string | undefined) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['seriesBooks', client?.baseUrl, seriesId],
    queryFn: () => client!.getSeriesBooks(seriesId!, 0, 250),
    enabled: Boolean(client && seriesId),
    staleTime: 15_000,
  });
}

export function useBook(bookId: string | undefined, opts?: { alwaysFresh?: boolean }) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['book', bookId],
    queryFn: () => client!.getBook(bookId!),
    enabled: Boolean(client && bookId),
    staleTime: opts?.alwaysFresh ? 0 : 15_000,
    refetchOnMount: opts?.alwaysFresh ? 'always' : true,
  });
}

export function useBookPages(
  bookId: string | undefined,
  opts?: { enabled?: boolean }
) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['bookPages', bookId],
    queryFn: () => client!.getBookPages(bookId!),
    enabled: Boolean(client && bookId && (opts?.enabled ?? true)),
    staleTime: 10 * 60_000,
  });
}

export function useCollections(search?: string) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['collections', client?.baseUrl, search ?? ''],
    queryFn: () => client!.getCollections({ search, size: 50 }),
    enabled: Boolean(client),
  });
}

export function useCollection(collectionId: string | undefined) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['collectionDetail', client?.baseUrl, collectionId],
    queryFn: () => client!.getCollection(collectionId!),
    enabled: Boolean(client && collectionId),
  });
}

export function useCollectionSeries(collectionId: string | undefined) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['collectionSeries', client?.baseUrl, collectionId],
    queryFn: () => client!.getCollectionSeries(collectionId!, 0, 100),
    enabled: Boolean(client && collectionId),
  });
}

export function useReadLists(search?: string) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['readLists', client?.baseUrl, search ?? ''],
    queryFn: () => client!.getReadLists({ search, size: 50 }),
    enabled: Boolean(client),
  });
}

export function useReadList(readListId: string | undefined) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['readListDetail', client?.baseUrl, readListId],
    queryFn: () => client!.getReadList(readListId!),
    enabled: Boolean(client && readListId),
  });
}

export function useReadListBooks(readListId: string | undefined) {
  const client = useKomgaClient();
  return useQuery({
    queryKey: ['readListBooks', client?.baseUrl, readListId],
    queryFn: () => client!.getReadListBooks(readListId!, 0, 250),
    enabled: Boolean(client && readListId),
    staleTime: 15_000,
  });
}

export function useGlobalSearch(query: string) {
  const client = useKomgaClient();
  const trimmed = query.trim();
  const enabled = Boolean(client && trimmed.length >= 2);

  const series = useQuery({
    queryKey: ['searchSeries', client?.baseUrl, trimmed],
    queryFn: () => client!.getSeriesList({ search: trimmed, size: 15 }),
    enabled,
  });

  const books = useQuery({
    queryKey: ['searchBooks', client?.baseUrl, trimmed],
    queryFn: () => client!.searchBooks(trimmed, 0, 15),
    enabled,
  });

  const collections = useQuery({
    queryKey: ['searchCollections', client?.baseUrl, trimmed],
    queryFn: () => client!.getCollections({ search: trimmed, size: 10 }),
    enabled,
  });

  const readLists = useQuery({
    queryKey: ['searchReadLists', client?.baseUrl, trimmed],
    queryFn: () => client!.getReadLists({ search: trimmed, size: 10 }),
    enabled,
  });

  return {
    series,
    books,
    collections,
    readLists,
    isLoading:
      enabled &&
      (series.isLoading || books.isLoading || collections.isLoading || readLists.isLoading),
  };
}

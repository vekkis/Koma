import {
  type AuthCredentials,
  buildAuthHeaders,
  normalizeServerUrl,
} from '@/auth/credentials';
import type {
  BookDto,
  CollectionDto,
  LibraryDto,
  PageDto,
  PageResponse,
  ReadListDto,
  ReadProgressUpdateRequest,
  SeriesDto,
  SeriesListParams,
  UserDto,
} from './types';

export interface AuthenticatedImageSource {
  uri: string;
  headers?: Record<string, string>;
}

export class KomgaApiError extends Error {
  readonly status: number;
  readonly isAuthError: boolean;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    status: number,
    options?: { isNetworkError?: boolean }
  ) {
    super(message);
    this.name = 'KomgaApiError';
    this.status = status;
    this.isAuthError = status === 401 || status === 403;
    this.isNetworkError = options?.isNetworkError ?? status === 0;
  }
}

export interface KomgaClientOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function buildQueryString(params: Record<string, string | number | string[] | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item) {
          parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(item)}`);
        }
      }
    } else {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

export class KomgaClient {
  readonly baseUrl: string;
  private readonly authHeaders: Record<string, string>;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(credentials: AuthCredentials, options?: KomgaClientOptions) {
    this.baseUrl = normalizeServerUrl(credentials.serverUrl);
    this.authHeaders = buildAuthHeaders(credentials);
    this.fetchFn = options?.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  getAuthHeaders(): Record<string, string> {
    return { ...this.authHeaders };
  }

  private async request<T>(
    path: string,
    init?: RequestInit & { allow404Null?: boolean }
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...this.authHeaders,
        ...(init?.headers as Record<string, string> | undefined),
      };

      const doFetch = this.fetchFn;
      const response = await doFetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });

      if (response.status === 404 && init?.allow404Null) {
        return null as T;
      }

      if (!response.ok) {
        let serverMessage = '';
        try {
          const text = await response.text();
          if (text) {
            try {
              const parsed = JSON.parse(text) as { message?: string; error?: string };
              serverMessage = parsed.message || parsed.error || '';
            } catch {
              serverMessage = text.slice(0, 200);
            }
          }
        } catch {
          // ignore body read errors
        }

        const friendlyMessage =
          response.status === 401
            ? 'Virheellinen API-avain tai käyttäjätunnus/salasana (401).'
            : response.status === 403
              ? 'Käyttö estetty tällä tunnuksella (403).'
              : response.status === 404
                ? `Resurssia ei löytynyt (${path}).`
                : serverMessage || `Palvelinvirhe (${response.status}).`;

        throw new KomgaApiError(friendlyMessage, response.status);
      }

      if (response.status === 204 || response.headers.get('content-length') === '0') {
        return undefined as T;
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType && !contentType.includes('application/json')) {
        return undefined as T;
      }

      const text = await response.text();
      if (!text) {
        return undefined as T;
      }

      return JSON.parse(text) as T;
    } catch (error) {
      if (error instanceof KomgaApiError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        throw new KomgaApiError(
          'Yhteys Komga-palvelimeen aikakatkaistiin.',
          0,
          { isNetworkError: true }
        );
      }

      const message =
        error instanceof Error
          ? `Verkkovirhe: ${error.message}`
          : 'Yhteyden muodostaminen Komga-palvelimeen epäonnistui.';

      throw new KomgaApiError(message, 0, { isNetworkError: true });
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Auth / User ---

  getMe(): Promise<UserDto> {
    return this.request<UserDto>('/api/v2/users/me');
  }

  // --- Libraries ---

  getLibraries(): Promise<LibraryDto[]> {
    return this.request<LibraryDto[]>('/api/v1/libraries');
  }

  // --- Home & Books ---

  async getKeepReading(page = 0, size = 20): Promise<PageResponse<BookDto>> {
    const query = buildQueryString({
      page,
      size,
      sort: 'readProgress.readDate,desc',
    });

    try {
      return await this.request<PageResponse<BookDto>>(`/api/v1/books/list${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          condition: {
            allOf: [
              {
                readStatus: {
                  operator: 'is',
                  value: 'IN_PROGRESS',
                },
              },
            ],
          },
        }),
      });
    } catch (err) {
      // Fallback for older Komga versions lacking POST /api/v1/books/list
      if (err instanceof KomgaApiError && (err.status === 404 || err.status === 405)) {
        const fallbackQuery = buildQueryString({
          read_status: 'IN_PROGRESS',
          page,
          size,
          sort: 'readProgress.readDate,desc',
        });
        return this.request<PageResponse<BookDto>>(`/api/v1/books${fallbackQuery}`);
      }
      throw err;
    }
  }

  getOnDeck(page = 0, size = 20): Promise<PageResponse<BookDto>> {
    const query = buildQueryString({ page, size });
    return this.request<PageResponse<BookDto>>(`/api/v1/books/ondeck${query}`);
  }

  getLatestBooks(page = 0, size = 20): Promise<PageResponse<BookDto>> {
    const query = buildQueryString({ page, size });
    return this.request<PageResponse<BookDto>>(`/api/v1/books/latest${query}`);
  }

  getBook(bookId: string): Promise<BookDto> {
    return this.request<BookDto>(`/api/v1/books/${encodeURIComponent(bookId)}`);
  }

  getBookPages(bookId: string): Promise<PageDto[]> {
    return this.request<PageDto[]>(`/api/v1/books/${encodeURIComponent(bookId)}/pages`);
  }

  getNextBook(bookId: string): Promise<BookDto | null> {
    return this.request<BookDto | null>(
      `/api/v1/books/${encodeURIComponent(bookId)}/next`,
      { allow404Null: true }
    );
  }

  getPreviousBook(bookId: string): Promise<BookDto | null> {
    return this.request<BookDto | null>(
      `/api/v1/books/${encodeURIComponent(bookId)}/previous`,
      { allow404Null: true }
    );
  }

  searchBooks(search: string, page = 0, size = 20): Promise<PageResponse<BookDto>> {
    const query = buildQueryString({ search, page, size });
    return this.request<PageResponse<BookDto>>(`/api/v1/books${query}`);
  }

  // --- Series ---

  getSeriesList(params: SeriesListParams = {}): Promise<PageResponse<SeriesDto>> {
    const query = buildQueryString({
      library_id: params.libraryId,
      read_status: params.readStatus,
      search: params.search,
      page: params.page ?? 0,
      size: params.size ?? 24,
      sort: params.sort ?? 'metadata.titleSort,asc',
    });
    return this.request<PageResponse<SeriesDto>>(`/api/v1/series${query}`);
  }

  getSeries(seriesId: string): Promise<SeriesDto> {
    return this.request<SeriesDto>(`/api/v1/series/${encodeURIComponent(seriesId)}`);
  }

  getSeriesBooks(
    seriesId: string,
    page = 0,
    size = 100
  ): Promise<PageResponse<BookDto>> {
    const query = buildQueryString({
      page,
      size,
      sort: 'metadata.numberSort,asc',
    });
    return this.request<PageResponse<BookDto>>(
      `/api/v1/series/${encodeURIComponent(seriesId)}/books${query}`
    );
  }

  markSeriesRead(seriesId: string): Promise<void> {
    return this.request<void>(
      `/api/v1/series/${encodeURIComponent(seriesId)}/read-progress`,
      { method: 'POST' }
    );
  }

  markSeriesUnread(seriesId: string): Promise<void> {
    return this.request<void>(
      `/api/v1/series/${encodeURIComponent(seriesId)}/read-progress`,
      { method: 'DELETE' }
    );
  }

  // --- Collections ---

  getCollections(params?: {
    search?: string;
    page?: number;
    size?: number;
  }): Promise<PageResponse<CollectionDto>> {
    const query = buildQueryString({
      search: params?.search,
      page: params?.page ?? 0,
      size: params?.size ?? 30,
    });
    return this.request<PageResponse<CollectionDto>>(`/api/v1/collections${query}`);
  }

  getCollection(collectionId: string): Promise<CollectionDto> {
    return this.request<CollectionDto>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}`
    );
  }

  getCollectionSeries(
    collectionId: string,
    page = 0,
    size = 30
  ): Promise<PageResponse<SeriesDto>> {
    const query = buildQueryString({ page, size });
    return this.request<PageResponse<SeriesDto>>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/series${query}`
    );
  }

  // --- Readlists ---

  getReadLists(params?: {
    search?: string;
    page?: number;
    size?: number;
  }): Promise<PageResponse<ReadListDto>> {
    const query = buildQueryString({
      search: params?.search,
      page: params?.page ?? 0,
      size: params?.size ?? 30,
    });
    return this.request<PageResponse<ReadListDto>>(`/api/v1/readlists${query}`);
  }

  getReadList(readListId: string): Promise<ReadListDto> {
    return this.request<ReadListDto>(
      `/api/v1/readlists/${encodeURIComponent(readListId)}`
    );
  }

  getReadListBooks(
    readListId: string,
    page = 0,
    size = 100
  ): Promise<PageResponse<BookDto>> {
    const query = buildQueryString({ page, size });
    return this.request<PageResponse<BookDto>>(
      `/api/v1/readlists/${encodeURIComponent(readListId)}/books${query}`
    );
  }

  getReadListNextBook(readListId: string, bookId: string): Promise<BookDto | null> {
    return this.request<BookDto | null>(
      `/api/v1/readlists/${encodeURIComponent(readListId)}/books/${encodeURIComponent(bookId)}/next`,
      { allow404Null: true }
    );
  }

  getReadListPreviousBook(readListId: string, bookId: string): Promise<BookDto | null> {
    return this.request<BookDto | null>(
      `/api/v1/readlists/${encodeURIComponent(readListId)}/books/${encodeURIComponent(bookId)}/previous`,
      { allow404Null: true }
    );
  }

  // --- Read Progress (Sync) ---

  updateReadProgress(bookId: string, body: ReadProgressUpdateRequest): Promise<void> {
    return this.request<void>(
      `/api/v1/books/${encodeURIComponent(bookId)}/read-progress`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );
  }

  deleteReadProgress(bookId: string): Promise<void> {
    return this.request<void>(
      `/api/v1/books/${encodeURIComponent(bookId)}/read-progress`,
      { method: 'DELETE' }
    );
  }

  // --- Authenticated Image Sources ---

  private imageSource(path: string): AuthenticatedImageSource {
    return {
      uri: `${this.baseUrl}${path}`,
      headers: { ...this.authHeaders },
    };
  }

  getBookPageImage(bookId: string, pageNumber: number): AuthenticatedImageSource {
    return this.imageSource(
      `/api/v1/books/${encodeURIComponent(bookId)}/pages/${pageNumber}`
    );
  }

  getBookPageThumbnail(bookId: string, pageNumber: number): AuthenticatedImageSource {
    return this.imageSource(
      `/api/v1/books/${encodeURIComponent(bookId)}/pages/${pageNumber}/thumbnail`
    );
  }

  getBookThumbnail(bookId: string): AuthenticatedImageSource {
    return this.imageSource(`/api/v1/books/${encodeURIComponent(bookId)}/thumbnail`);
  }

  getSeriesThumbnail(seriesId: string): AuthenticatedImageSource {
    return this.imageSource(`/api/v1/series/${encodeURIComponent(seriesId)}/thumbnail`);
  }

  getCollectionThumbnail(collectionId: string): AuthenticatedImageSource {
    return this.imageSource(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/thumbnail`
    );
  }

  getReadListThumbnail(readListId: string): AuthenticatedImageSource {
    return this.imageSource(
      `/api/v1/readlists/${encodeURIComponent(readListId)}/thumbnail`
    );
  }
}

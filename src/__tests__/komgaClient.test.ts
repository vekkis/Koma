import { KomgaApiError, KomgaClient } from '@/api/komgaClient';
import { encodeBase64 } from '@/auth/base64';
import { buildAuthHeaders, normalizeServerUrl } from '@/auth/credentials';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as Response;
}

describe('KomgaClient & auth helpers', () => {
  test('normalizeServerUrl trims trailing slashes and rejects missing scheme', () => {
    expect(normalizeServerUrl('  https://komga.local:25600///  ')).toBe(
      'https://komga.local:25600'
    );
    expect(() => normalizeServerUrl('komga.local:25600')).toThrow();
    expect(() => normalizeServerUrl('')).toThrow();
  });

  test('buildAuthHeaders supports API Key and UTF-8 Basic Auth', () => {
    expect(
      buildAuthHeaders({
        serverUrl: 'https://komga.local',
        authType: 'apiKey',
        apiKey: 'secret-key',
      })
    ).toEqual({ 'X-API-Key': 'secret-key' });

    const basic = buildAuthHeaders({
      serverUrl: 'https://komga.local',
      authType: 'basic',
      email: 'lukija@example.com',
      password: 'salasana',
    });
    expect(basic.Authorization).toBe(
      `Basic ${encodeBase64('lukija@example.com:salasana')}`
    );
  });

  test('getKeepReading falls back to GET /api/v1/books when POST /list returns 404', async () => {
    const calls: { url: string; method?: string }[] = [];
    const mockFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method });
      if (url.includes('/api/v1/books/list')) {
        return jsonResponse({ message: 'Not Found' }, 404);
      }
      return jsonResponse({
        content: [],
        totalElements: 0,
        totalPages: 0,
        size: 20,
        number: 0,
        first: true,
        last: true,
        empty: true,
        numberOfElements: 0,
      });
    }) as unknown as typeof fetch;

    const client = new KomgaClient(
      { serverUrl: 'http://192.168.1.10:25600/', authType: 'apiKey', apiKey: 'abc' },
      { fetchFn: mockFetch }
    );

    const res = await client.getKeepReading(0, 10);
    expect(res.content).toEqual([]);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toContain('/api/v1/books/list');
    expect(calls[1].url).toContain('/api/v1/books?read_status=IN_PROGRESS');
  });

  test('updateReadProgress sends PATCH and accepts 204 No Content', async () => {
    const mockFetch = jest.fn(async () => ({
      ok: true,
      status: 204,
      headers: new Headers(),
      text: async () => '',
    })) as unknown as typeof fetch;

    const client = new KomgaClient(
      { serverUrl: 'https://komga.local', authType: 'apiKey', apiKey: 'key123' },
      { fetchFn: mockFetch }
    );

    await expect(
      client.updateReadProgress('book-42', { page: 17, completed: false })
    ).resolves.toBeUndefined();

    expect(mockFetch).toHaveBeenCalledWith(
      'https://komga.local/api/v1/books/book-42/read-progress',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ page: 17, completed: false }),
      })
    );
  });

  test('getNextBook returns null on 404 and classifies 401 as auth error', async () => {
    const mockFetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 404))
      .mockResolvedValueOnce(jsonResponse({}, 401)) as unknown as typeof fetch;

    const client = new KomgaClient(
      { serverUrl: 'https://komga.local', authType: 'apiKey', apiKey: 'bad' },
      { fetchFn: mockFetch }
    );

    expect(await client.getNextBook('last-book')).toBeNull();
    await expect(client.getMe()).rejects.toMatchObject({
      status: 401,
      isAuthError: true,
    } satisfies Partial<KomgaApiError>);
  });

  test('invokes fetchFn without binding this to KomgaClient (prevents browser Illegal invocation)', async () => {
    let capturedThis: unknown = 'unset';
    const strictFetch = function (this: unknown) {
      capturedThis = this;
      return Promise.resolve(jsonResponse({ id: 'u1', email: 'a@b.c', roles: [], sharedAllLibraries: true, sharedLibrariesIds: [] }));
    } as unknown as typeof fetch;

    const client = new KomgaClient(
      { serverUrl: 'http://komga:25600', authType: 'apiKey', apiKey: 'abc' },
      { fetchFn: strictFetch }
    );

    await client.getMe();
    expect(capturedThis).not.toBe(client);
  });
});

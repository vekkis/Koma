import { checkForAppUpdate } from '@/updater/githubUpdater';
import { useUpdateStore } from '@/updater/updateStore';
import {
  compareVersions,
  isNewerVersion,
  parseVersion,
} from '@/updater/versionCompare';

describe('versionCompare', () => {
  test('parses standard and beta tags', () => {
    expect(parseVersion('1.0.4')).toEqual({
      major: 1,
      minor: 0,
      patch: 4,
      prerelease: null,
    });
    expect(parseVersion('v1.0.5-beta.2')).toEqual({
      major: 1,
      minor: 0,
      patch: 5,
      prerelease: 'beta.2',
    });
    expect(parseVersion('invalid')).toBeNull();
  });

  test('avoids infinite self-update loop between 1.0.4 and v1.0.4-beta', () => {
    expect(compareVersions('v1.0.4-beta', '1.0.4')).toBe(0);
    expect(isNewerVersion('1.0.4', 'v1.0.4-beta')).toBe(false);
  });

  test('detects newer and older versions accurately', () => {
    expect(isNewerVersion('1.0.4', 'v1.0.5-beta')).toBe(true);
    expect(isNewerVersion('1.0.4', 'v1.1.0')).toBe(true);
    expect(isNewerVersion('1.0.4', 'v1.0.3-beta')).toBe(false);
    expect(isNewerVersion('1.0.4-beta.1', 'v1.0.4-beta.2')).toBe(true);
    expect(isNewerVersion('1.0.4-beta.2', 'v1.0.4-beta.10')).toBe(true);
  });
});

describe('checkForAppUpdate', () => {
  test('skips drafts and releases without apk, picks highest prerelease with apk', async () => {
    const releases = [
      {
        tag_name: 'v2.0.0-draft',
        name: 'Draft',
        body: 'Draft notes',
        html_url: 'https://github.com/vekkis/sivu/releases/tag/v2.0.0-draft',
        draft: true,
        prerelease: true,
        published_at: '2026-12-27T01:00:00Z',
        assets: [
          {
            name: 'sivu-beta.apk',
            browser_download_url: 'https://example.com/draft.apk',
            size: 100,
          },
        ],
      },
      {
        tag_name: 'v1.0.6-beta',
        name: 'No APK yet',
        body: '',
        html_url: 'https://github.com/vekkis/sivu/releases/tag/v1.0.6-beta',
        draft: false,
        prerelease: true,
        published_at: '2026-12-27T00:50:00Z',
        assets: [],
      },
      {
        tag_name: 'v1.0.4-beta',
        name: 'sivu v1.0.4-beta',
        body: 'Older release',
        html_url: 'https://github.com/vekkis/sivu/releases/tag/v1.0.4-beta',
        draft: false,
        prerelease: true,
        published_at: '2026-12-26T20:00:00Z',
        assets: [
          {
            name: 'sivu-beta.apk',
            browser_download_url: 'https://example.com/104.apk',
            size: 50000000,
          },
        ],
      },
      {
        tag_name: 'v1.0.5-beta',
        name: 'sivu v1.0.5-beta',
        body: 'New features',
        html_url: 'https://github.com/vekkis/sivu/releases/tag/v1.0.5-beta',
        draft: false,
        prerelease: true,
        published_at: '2026-12-27T00:00:00Z',
        assets: [
          {
            name: 'checksums.txt',
            browser_download_url: 'https://example.com/checksums.txt',
            size: 100,
          },
          {
            name: 'sivu-beta.apk',
            browser_download_url: 'https://example.com/105.apk',
            size: 51234567,
          },
        ],
      },
    ];

    const fetchFn = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => releases,
    })) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      fetchFn,
      currentVersion: '1.0.4',
    });

    expect(result).not.toBeNull();
    expect(result?.latestTag).toBe('v1.0.5-beta');
    expect(result?.apkUrl).toBe('https://example.com/105.apk');
    expect(result?.apkSizeBytes).toBe(51234567);
    expect(result?.hasUpdate).toBe(true);
  });

  test('throws clear error on non-2xx HTTP status', async () => {
    const fetchFn = jest.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
    })) as unknown as typeof fetch;

    await expect(
      checkForAppUpdate({ fetchFn, currentVersion: '1.0.4' })
    ).rejects.toThrow('HTTP 403');
  });
});

describe('useUpdateStore', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useUpdateStore.setState({
      status: 'idle',
      updateInfo: null,
      progress: null,
      errorMessage: null,
      dismissedTag: null,
      lastCheckedAt: null,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('silent check swallows network errors without entering error state', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new Error('Network unreachable');
    }) as unknown as typeof fetch;

    const res = await useUpdateStore.getState().checkForUpdates(true);
    expect(res).toBeNull();
    expect(useUpdateStore.getState().status).toBe('idle');
    expect(useUpdateStore.getState().errorMessage).toBeNull();
  });

  test('manual check transitions to error on failure', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new Error('Offline');
    }) as unknown as typeof fetch;

    await useUpdateStore.getState().checkForUpdates(false);
    expect(useUpdateStore.getState().status).toBe('error');
    expect(useUpdateStore.getState().errorMessage).toBe('Offline');
  });

  test('manual check detects available update and supports dismissBanner', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        {
          tag_name: 'v1.0.5-beta',
          name: 'sivu v1.0.5-beta',
          body: 'Update!',
          html_url: 'https://github.com/vekkis/sivu/releases/tag/v1.0.5-beta',
          draft: false,
          prerelease: true,
          published_at: '2026-12-27T01:00:00Z',
          assets: [
            {
              name: 'sivu-beta.apk',
              browser_download_url: 'https://example.com/sivu-beta.apk',
              size: 12345,
            },
          ],
        },
      ],
    })) as unknown as typeof fetch;

    await useUpdateStore.getState().checkForUpdates(false);
    expect(useUpdateStore.getState().status).toBe('available');
    expect(useUpdateStore.getState().updateInfo?.latestTag).toBe('v1.0.5-beta');

    useUpdateStore.getState().dismissBanner();
    expect(useUpdateStore.getState().dismissedTag).toBe('v1.0.5-beta');
  });

  test('manual check sets up_to_date when tag matches installed version', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        {
          tag_name: 'v1.0.4-beta',
          name: 'sivu v1.0.4-beta',
          body: '',
          html_url: 'https://github.com/vekkis/sivu/releases/tag/v1.0.4-beta',
          draft: false,
          prerelease: true,
          published_at: '2026-12-27T01:00:00Z',
          assets: [
            {
              name: 'sivu-beta.apk',
              browser_download_url: 'https://example.com/sivu-beta.apk',
              size: 12345,
            },
          ],
        },
      ],
    })) as unknown as typeof fetch;

    await useUpdateStore.getState().checkForUpdates(false);
    expect(useUpdateStore.getState().status).toBe('up_to_date');
  });
});

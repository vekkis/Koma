import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

import { t } from '@/i18n';
import { compareVersions, isNewerVersion } from './versionCompare';

export const GITHUB_RELEASES_URL =
  'https://api.github.com/repos/vekkis/sivu/releases?per_page=10';

const UPDATE_TEMP_FILENAME = 'sivu-update.apk.part';
const UPDATE_FINAL_FILENAME = 'sivu-update.apk';
// Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
const INSTALL_INTENT_FLAGS = 0x10000001;

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubRelease {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  published_at?: string | null;
  assets?: GitHubReleaseAsset[];
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestTag: string;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt: string;
  apkUrl: string;
  apkName: string;
  apkSizeBytes: number;
  hasUpdate: boolean;
}

export interface DownloadUpdateProgress {
  bytesWritten: number;
  totalBytes: number;
  percent: number;
}

export function getCurrentAppVersion(): string {
  return Constants.expoConfig?.version ?? '1.0.4';
}

export async function checkForAppUpdate(options?: {
  fetchFn?: typeof fetch;
  currentVersion?: string;
}): Promise<AppUpdateInfo | null> {
  const doFetch =
    options?.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
  const currentVersion = options?.currentVersion ?? getCurrentAppVersion();

  const response = await doFetch(GITHUB_RELEASES_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (!response.ok) {
    throw new Error(t('updater.checkFailedHttp', { status: response.status }));
  }

  const releases = (await response.json()) as GitHubRelease[];
  if (!Array.isArray(releases)) {
    return null;
  }

  const valid = releases
    .filter((rel) => !rel.draft && Array.isArray(rel.assets))
    .map((rel) => {
      const apkAsset = rel.assets!.find((asset) =>
        asset.name.toLowerCase().endsWith('.apk')
      );
      return apkAsset ? { release: rel, apkAsset } : null;
    })
    .filter(
      (item): item is { release: GitHubRelease; apkAsset: GitHubReleaseAsset } =>
        item !== null
    );

  if (valid.length === 0) {
    return null;
  }

  valid.sort((a, b) => {
    const verCmp = compareVersions(b.release.tag_name, a.release.tag_name);
    if (verCmp !== 0) return verCmp;
    const dateA = a.release.published_at ?? '';
    const dateB = b.release.published_at ?? '';
    return dateB.localeCompare(dateA);
  });

  const { release, apkAsset } = valid[0];

  return {
    currentVersion,
    latestTag: release.tag_name,
    releaseName: release.name?.trim() || release.tag_name,
    releaseNotes: release.body?.trim() || '',
    releaseUrl: release.html_url,
    publishedAt: release.published_at ?? '',
    apkUrl: apkAsset.browser_download_url,
    apkName: apkAsset.name,
    apkSizeBytes: apkAsset.size ?? 0,
    hasUpdate: isNewerVersion(currentVersion, release.tag_name),
  };
}

export async function downloadAndInstallApk(
  info: AppUpdateInfo,
  options?: {
    onProgress?: (progress: DownloadUpdateProgress) => void;
    signal?: AbortSignal;
    onBeforeInstall?: () => void;
  }
): Promise<void> {
  if (Platform.OS !== 'android') {
    await Linking.openURL(info.releaseUrl);
    return;
  }

  const tempFile = new File(Paths.cache, UPDATE_TEMP_FILENAME);
  const destFile = new File(Paths.cache, UPDATE_FINAL_FILENAME);

  try {
    await File.downloadFileAsync(info.apkUrl, tempFile, {
      idempotent: true,
      signal: options?.signal,
      onProgress: (data) => {
        const total =
          data.totalBytes > 0 ? data.totalBytes : info.apkSizeBytes;
        const percent =
          total > 0
            ? Math.min(100, Math.round((data.bytesWritten / total) * 100))
            : 0;
        options?.onProgress?.({
          bytesWritten: data.bytesWritten,
          totalBytes: total,
          percent,
        });
      },
    });

    if (destFile.exists) {
      destFile.delete();
    }
    await tempFile.move(destFile);

    options?.onBeforeInstall?.();

    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: destFile.contentUri,
      type: 'application/vnd.android.package-archive',
      flags: INSTALL_INTENT_FLAGS,
    });
  } catch (err) {
    try {
      if (tempFile.exists) {
        tempFile.delete();
      }
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

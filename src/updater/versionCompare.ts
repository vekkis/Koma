export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;

export function parseVersion(raw: string): ParsedVersion | null {
  const trimmed = raw.trim();
  const match = VERSION_RE.exec(trimmed);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function comparePrerelease(a: string, b: string): number {
  const aParts = a.split('.');
  const bParts = b.split('.');
  const maxLen = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < maxLen; i++) {
    const aPart = aParts[i];
    const bPart = bParts[i];
    if (aPart === undefined) return -1;
    if (bPart === undefined) return 1;
    if (aPart === bPart) continue;

    const aNum = /^\d+$/.test(aPart) ? Number(aPart) : null;
    const bNum = /^\d+$/.test(bPart) ? Number(bPart) : null;
    if (aNum !== null && bNum !== null) {
      return aNum < bNum ? -1 : 1;
    }
    return aPart < bPart ? -1 : 1;
  }

  return 0;
}

/**
 * Compares two version strings. Returns -1 if a < b, 0 if equal, 1 if a > b.
 *
 * When numeric major.minor.patch are equal and only one side carries a
 * prerelease tag (e.g. app.json "1.0.4" vs GitHub tag "v1.0.4-beta"), they are
 * treated as equal (0) so an installed beta build does not re-prompt for itself.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);

  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;

  if (pa.prerelease && pb.prerelease) {
    return comparePrerelease(pa.prerelease, pb.prerelease);
  }

  return 0;
}

export function isNewerVersion(currentVersion: string, candidateTag: string): boolean {
  return compareVersions(candidateTag, currentVersion) > 0;
}

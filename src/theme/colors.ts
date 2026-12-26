export const colors = {
  // Surfaces
  background: '#0D0F14',
  surface: '#161A23',
  surfaceElevated: '#1E2330',
  surfaceMuted: '#252B3B',
  overlay: 'rgba(13, 15, 20, 0.92)',

  // Borders
  border: '#262C3D',
  borderStrong: '#363F56',

  // Accent
  primary: '#6366F1',
  primaryLight: '#818CF8',
  primaryMuted: 'rgba(99, 102, 241, 0.16)',

  // Semantic
  success: '#22C55E',
  successMuted: 'rgba(34, 197, 94, 0.16)',
  warning: '#F59E0B',
  warningMuted: 'rgba(245, 158, 11, 0.16)',
  danger: '#EF4444',
  dangerMuted: 'rgba(239, 68, 68, 0.16)',

  // Text
  text: '#F3F4F6',
  textSecondary: '#A1A9BC',
  textMuted: '#6B748A',
  textOnPrimary: '#FFFFFF',
} as const;

export type ReaderBackgroundTheme = 'oled' | 'dark' | 'sepia' | 'light';

export const readerThemes: Record<
  ReaderBackgroundTheme,
  { background: string; label: string; isDark: boolean }
> = {
  oled: { background: '#000000', label: 'OLED-musta', isDark: true },
  dark: { background: '#14171F', label: 'Tumma', isDark: true },
  sepia: { background: '#E8DFC8', label: 'Seepia', isDark: false },
  light: { background: '#FFFFFF', label: 'Vaalea', isDark: false },
};

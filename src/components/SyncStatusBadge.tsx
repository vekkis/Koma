import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTranslation } from '@/i18n';
import { useSyncStore } from '@/sync/progressSyncManager';
import { colors } from '@/theme/colors';

interface SyncStatusBadgeProps {
  compact?: boolean;
  onPress?: () => void;
}

export function SyncStatusBadge({ compact = false, onPress }: SyncStatusBadgeProps) {
  const { t } = useTranslation();
  const status = useSyncStore((state) => state.status);
  const pendingCount = useSyncStore((state) => state.pendingCount);
  const conflictCount = useSyncStore((state) => Object.keys(state.conflicts).length);

  let iconName: keyof typeof Ionicons.glyphMap = 'cloud-done-outline';
  let tint: string = colors.success;
  let bg: string = colors.successMuted;
  let label = t('sync.synced');

  if (conflictCount > 0) {
    iconName = 'git-compare-outline';
    tint = colors.warning;
    bg = colors.warningMuted;
    label = t('sync.conflictCount', { count: conflictCount });
  } else if (status === 'syncing') {
    iconName = 'cloud-upload-outline';
    tint = colors.primaryLight;
    bg = colors.primaryMuted;
    label =
      pendingCount > 0
        ? t('sync.syncingCount', { count: pendingCount })
        : t('sync.syncing');
  } else if (status === 'offline') {
    iconName = 'cloud-offline-outline';
    tint = colors.warning;
    bg = colors.warningMuted;
    label =
      pendingCount > 0
        ? t('sync.offlineQueued', { count: pendingCount })
        : t('sync.offline');
  } else if (status === 'error') {
    iconName = 'alert-circle-outline';
    tint = colors.danger;
    bg = colors.dangerMuted;
    label =
      pendingCount > 0
        ? t('sync.errorQueued', { count: pendingCount })
        : t('sync.error');
  } else if (pendingCount > 0) {
    iconName = 'time-outline';
    tint = colors.primaryLight;
    bg = colors.primaryMuted;
    label = t('sync.queued', { count: pendingCount });
  }

  const content = (
    <View style={[styles.badge, { backgroundColor: bg }, compact && styles.compact]}>
      <Ionicons name={iconName} size={compact ? 14 : 15} color={tint} />
      {!compact && (
        <Text style={[styles.label, { color: tint }]} numberOfLines={1}>
          {label}
        </Text>
      )}
    </View>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} hitSlop={8}>
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  compact: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
});

import NetInfo from '@react-native-community/netinfo';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus, Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAuthStore } from '@/auth/authStore';
import { LoadingView } from '@/components/StateViews';
import { downloadManager } from '@/downloads/downloadService';
import { useTranslation } from '@/i18n';
import { useSettingsStore } from '@/store/settingsStore';
import { progressSyncManager, queryClient } from '@/sync/syncService';
import { colors } from '@/theme/colors';
import { useUpdateStore } from '@/updater/updateStore';

function AppShell() {
  const router = useRouter();
  const segments = useSegments();
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const credentials = useAuthStore((state) => state.credentials);
  const hydrate = useAuthStore((state) => state.hydrate);
  useSettingsStore((state) => state.language);
  const [settingsHydrated, setSettingsHydrated] = useState<boolean>(() =>
    useSettingsStore.persist.hasHydrated()
  );
  const { t } = useTranslation();

  useEffect(() => {
    if (useSettingsStore.persist.hasHydrated()) {
      setSettingsHydrated(true);
      return;
    }
    const unsub = useSettingsStore.persist.onFinishHydration(() => {
      setSettingsHydrated(true);
    });
    return unsub;
  }, []);

  const isReady = isHydrated && settingsHydrated;

  // Hydrate auth credentials, offline sync queue, and local downloads on launch
  useEffect(() => {
    void hydrate();
    void downloadManager.hydrate();
    void progressSyncManager.hydrate().then(() => {
      void progressSyncManager.flushAllPending();
    });
  }, [hydrate]);

  const wasOnlineRef = useRef<boolean | null>(null);

  // Monitor network connectivity and flush offline sync queue only when reconnecting
  useEffect(() => {
    const unsubNet = NetInfo.addEventListener((state) => {
      const online =
        state.isConnected !== false && state.isInternetReachable !== false;
      const previouslyOffline = wasOnlineRef.current === false;
      wasOnlineRef.current = online;
      progressSyncManager.setOfflineState(online);
      if (online && previouslyOffline) {
        void progressSyncManager.flushAllPending();
        if (useAuthStore.getState().credentials) {
          void downloadManager.retryAllFailed();
        }
      }
    });

    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        if (useAuthStore.getState().credentials) {
          void downloadManager.retryAllFailed();
        }
        void progressSyncManager.flushAllPending().then(() => {
          void queryClient.invalidateQueries({ queryKey: ['keepReading'] });
          void queryClient.invalidateQueries({ queryKey: ['onDeck'] });
        });
      }
    };

    const appStateSub = AppState.addEventListener('change', handleAppState);

    return () => {
      unsubNet();
      appStateSub.remove();
    };
  }, []);

  // Check for in-app Android APK updates silently shortly after launch
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const timer = setTimeout(() => {
      void useUpdateStore.getState().checkForUpdates(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Auth gate redirect
  useEffect(() => {
    if (!isReady) return;
    const inLogin = segments[0] === 'login';
    if (!credentials && !inLogin) {
      router.replace('/login');
    } else if (credentials && inLogin) {
      router.replace('/(tabs)');
    }
  }, [isReady, credentials, segments, router]);

  if (!isReady) {
    return <LoadingView label={t('app.starting')} />;
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen
        name="series/[seriesId]"
        options={{ title: t('nav.series'), headerBackTitle: t('common.back') }}
      />
      <Stack.Screen
        name="collection/[collectionId]"
        options={{
          title: t('nav.collection'),
          headerBackTitle: t('common.back'),
        }}
      />
      <Stack.Screen
        name="readlist/[readlistId]"
        options={{
          title: t('nav.readlist'),
          headerBackTitle: t('common.back'),
        }}
      />
      <Stack.Screen
        name="reader/[bookId]"
        options={{
          headerShown: false,
          animation: 'fade',
          gestureEnabled: false,
        }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="light" />
          <AppShell />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});

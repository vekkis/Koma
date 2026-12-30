import { Ionicons } from '@expo/vector-icons';
import { Tabs, usePathname, useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppLogo } from '@/components/AppLogo';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { type TranslationKey, useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getTabBarMetrics } from '@/theme/safeArea';

interface NavItem {
  name: string;
  href:
    | '/(tabs)'
    | '/(tabs)/libraries'
    | '/(tabs)/downloads'
    | '/(tabs)/collections'
    | '/(tabs)/search'
    | '/(tabs)/settings';
  labelKey:
    | 'nav.home'
    | 'nav.libraries'
    | 'nav.downloads'
    | 'nav.collections'
    | 'nav.search'
    | 'nav.settings';
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  match: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    name: 'index',
    href: '/(tabs)',
    labelKey: 'nav.home',
    icon: 'home-outline',
    activeIcon: 'home',
    match: (p) => p === '/' || p === '/index',
  },
  {
    name: 'libraries',
    href: '/(tabs)/libraries',
    labelKey: 'nav.libraries',
    icon: 'library-outline',
    activeIcon: 'library',
    match: (p) => p.startsWith('/libraries'),
  },
  {
    name: 'downloads',
    href: '/(tabs)/downloads',
    labelKey: 'nav.downloads',
    icon: 'cloud-download-outline',
    activeIcon: 'cloud-download',
    match: (p) => p.startsWith('/downloads'),
  },
  {
    name: 'collections',
    href: '/(tabs)/collections',
    labelKey: 'nav.collections',
    icon: 'albums-outline',
    activeIcon: 'albums',
    match: (p) => p.startsWith('/collections'),
  },
  {
    name: 'search',
    href: '/(tabs)/search',
    labelKey: 'nav.search',
    icon: 'search-outline',
    activeIcon: 'search',
    match: (p) => p.startsWith('/search'),
  },
  {
    name: 'settings',
    href: '/(tabs)/settings',
    labelKey: 'nav.settings',
    icon: 'settings-outline',
    activeIcon: 'settings',
    match: (p) => p.startsWith('/settings'),
  },
];

function TabletNavRail() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const router = useRouter();

  return (
    <View
      style={[
        styles.rail,
        {
          width: 92 + insets.left,
          paddingLeft: insets.left,
          paddingTop: insets.top + 16,
          paddingBottom: getBottomInsetPadding(insets, 16, 8),
        },
      ]}
    >
      <AppLogo size={42} borderRadius={12} />

      <View style={styles.railItems}>
        {NAV_ITEMS.map((item) => {
          const active = item.match(pathname);
          return (
            <Pressable
              key={item.name}
              onPress={() => router.replace(item.href)}
              style={[styles.railItem, active && styles.railItemActive]}
            >
              <Ionicons
                name={active ? item.activeIcon : item.icon}
                size={22}
                color={active ? colors.primaryLight : colors.textMuted}
              />
              <Text
                style={[styles.railLabel, active && styles.railLabelActive]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {t(item.labelKey as TranslationKey)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();
  const { isTablet } = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  const tabBarMetrics = getTabBarMetrics(insets);

  const tabsNavigator = (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: isTablet
          ? { display: 'none' }
          : {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              ...tabBarMetrics,
            },
        tabBarActiveTintColor: colors.primaryLight,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('nav.home'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={22} color={typeof color === 'string' ? color : colors.primaryLight} />
          ),
        }}
      />
      <Tabs.Screen
        name="libraries"
        options={{
          title: t('nav.libraries'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'library' : 'library-outline'}
              size={22}
              color={typeof color === 'string' ? color : colors.primaryLight}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="downloads"
        options={{
          title: t('nav.downloads'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'cloud-download' : 'cloud-download-outline'}
              size={22}
              color={typeof color === 'string' ? color : colors.primaryLight}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="collections"
        options={{
          title: t('nav.collections'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'albums' : 'albums-outline'}
              size={22}
              color={typeof color === 'string' ? color : colors.primaryLight}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: t('nav.search'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'search' : 'search-outline'}
              size={22}
              color={typeof color === 'string' ? color : colors.primaryLight}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('nav.settings'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'settings' : 'settings-outline'}
              size={22}
              color={typeof color === 'string' ? color : colors.primaryLight}
            />
          ),
        }}
      />
    </Tabs>
  );

  if (isTablet) {
    return (
      <View style={styles.tabletShell}>
        <TabletNavRail />
        <View style={styles.tabletContent}>{tabsNavigator}</View>
      </View>
    );
  }

  return tabsNavigator;
}

const styles = StyleSheet.create({
  tabletShell: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.background,
  },
  tabletContent: {
    flex: 1,
  },
  rail: {
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    alignItems: 'center',
    gap: 20,
  },
  railItems: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    gap: 6,
  },
  railItem: {
    width: 78,
    paddingVertical: 10,
    paddingHorizontal: 2,
    borderRadius: 12,
    alignItems: 'center',
    gap: 4,
  },
  railItemActive: {
    backgroundColor: colors.primaryMuted,
  },
  railLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  railLabelActive: {
    color: colors.primaryLight,
  },
});

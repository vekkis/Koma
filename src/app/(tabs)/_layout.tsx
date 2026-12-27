import { Ionicons } from '@expo/vector-icons';
import { Tabs, usePathname, useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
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
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  match: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    name: 'index',
    href: '/(tabs)',
    label: 'Etusivu',
    icon: 'home-outline',
    activeIcon: 'home',
    match: (p) => p === '/' || p === '/index',
  },
  {
    name: 'libraries',
    href: '/(tabs)/libraries',
    label: 'Kirjastot',
    icon: 'library-outline',
    activeIcon: 'library',
    match: (p) => p.startsWith('/libraries'),
  },
  {
    name: 'downloads',
    href: '/(tabs)/downloads',
    label: 'Ladatut',
    icon: 'cloud-download-outline',
    activeIcon: 'cloud-download',
    match: (p) => p.startsWith('/downloads'),
  },
  {
    name: 'collections',
    href: '/(tabs)/collections',
    label: 'Kokoelmat',
    icon: 'albums-outline',
    activeIcon: 'albums',
    match: (p) => p.startsWith('/collections'),
  },
  {
    name: 'search',
    href: '/(tabs)/search',
    label: 'Haku',
    icon: 'search-outline',
    activeIcon: 'search',
    match: (p) => p.startsWith('/search'),
  },
  {
    name: 'settings',
    href: '/(tabs)/settings',
    label: 'Asetukset',
    icon: 'settings-outline',
    activeIcon: 'settings',
    match: (p) => p.startsWith('/settings'),
  },
];

function TabletNavRail() {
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
      <View style={styles.railLogo}>
        <Ionicons name="book" size={20} color={colors.textOnPrimary} />
      </View>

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
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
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
          title: 'Etusivu',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={22} color={typeof color === 'string' ? color : colors.primaryLight} />
          ),
        }}
      />
      <Tabs.Screen
        name="libraries"
        options={{
          title: 'Kirjastot',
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
          title: 'Ladatut',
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
          title: 'Kokoelmat',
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
          title: 'Haku',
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
          title: 'Asetukset',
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
  railLogo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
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

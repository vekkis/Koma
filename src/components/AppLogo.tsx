import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTranslation } from '@/i18n';
import { colors } from '@/theme/colors';

const APP_ICON_SOURCE = require('../../assets/icon.png');

export interface AppLogoProps {
  /** Square width and height in dp (defaults to 48). */
  size?: number;
  /** Optional custom border radius (defaults to ~27% of size). */
  borderRadius?: number;
  /** Optional container style override. */
  style?: StyleProp<ViewStyle>;
}

/**
 * Brand logo mark for sivu, rendered from the bundled app icon so the in-app
 * identity matches the home-screen launcher icon across Android, iOS, and web.
 */
export function AppLogo({ size = 48, borderRadius, style }: AppLogoProps) {
  const { t } = useTranslation();
  const radius = borderRadius ?? Math.round(size * 0.27);

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: radius,
        },
        style,
      ]}
    >
      <Image
        source={APP_ICON_SOURCE}
        style={styles.image}
        contentFit="cover"
        transition={0}
        accessibilityLabel={t('common.logoAccessibilityLabel')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.28)',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});

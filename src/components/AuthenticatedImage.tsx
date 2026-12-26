import { Ionicons } from '@expo/vector-icons';
import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';
import React, { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { AuthenticatedImageSource } from '@/api/komgaClient';
import { colors } from '@/theme/colors';

interface AuthenticatedImageProps {
  source: AuthenticatedImageSource | null | undefined;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  contentFit?: ImageContentFit;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  priority?: 'low' | 'normal' | 'high';
  transition?: number;
  onLoadEnd?: () => void;
  onError?: () => void;
}

export function AuthenticatedImage({
  source,
  style,
  imageStyle,
  contentFit = 'cover',
  fallbackIcon = 'book-outline',
  priority = 'normal',
  transition = 180,
  onLoadEnd,
  onError,
}: AuthenticatedImageProps) {
  const [hasError, setHasError] = useState(false);

  if (!source?.uri || hasError) {
    return (
      <View style={[styles.placeholder, style]}>
        <Ionicons name={fallbackIcon} size={28} color={colors.textMuted} />
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      <Image
        source={{ uri: source.uri, headers: source.headers }}
        style={[StyleSheet.absoluteFill, imageStyle]}
        contentFit={contentFit}
        cachePolicy="memory-disk"
        priority={priority}
        transition={transition}
        onLoadEnd={onLoadEnd}
        onError={() => {
          setHasError(true);
          onError?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
});

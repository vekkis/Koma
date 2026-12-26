import { useWindowDimensions } from 'react-native';

export interface ResponsiveLayout {
  width: number;
  height: number;
  isTablet: boolean;
  isLandscape: boolean;
  isTabletLandscape: boolean;
  gridColumns: number;
  horizontalPadding: number;
  gridGap: number;
  cardWidth: number;
  railWidth: number;
}

export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const minDim = Math.min(width, height);
  const isTablet = minDim >= 600 || width >= 768;
  const isLandscape = width > height;
  const isTabletLandscape = isLandscape && width >= 768;
  const railWidth = isTablet ? 88 : 0;
  const contentWidth = Math.max(280, width - railWidth);

  let gridColumns = 2;
  if (isTablet && isLandscape) {
    gridColumns = width >= 1100 ? 6 : 5;
  } else if (isTablet) {
    gridColumns = 4;
  } else if (isLandscape) {
    gridColumns = 4;
  } else {
    gridColumns = width >= 400 ? 3 : 2;
  }

  const horizontalPadding = isTablet ? 20 : 14;
  const gridGap = isTablet ? 14 : 10;
  const totalGap = gridGap * (gridColumns - 1);
  const cardWidth = Math.floor(
    (contentWidth - horizontalPadding * 2 - totalGap) / gridColumns
  );

  return {
    width,
    height,
    isTablet,
    isLandscape,
    isTabletLandscape,
    gridColumns,
    horizontalPadding,
    gridGap,
    cardWidth: Math.max(96, cardWidth),
    railWidth,
  };
}

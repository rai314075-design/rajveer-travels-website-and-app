import { Image } from 'expo-image';
import { Text, View } from 'react-native';
import { cloudinaryImageUrl } from '@rajveer/shared';
import { colors, radius } from '@/lib/theme';

export function BusPhotoThumbnail({ url, width = 64, aspect = 1 }: { url?: string | null; width?: number; aspect?: number }) {
  return <View accessibilityLabel="Bus photo" style={{ width, height: width / aspect, overflow: 'hidden', borderRadius: radius.md, backgroundColor: colors.gray100, alignItems: 'center', justifyContent: 'center' }}>
    {url ? <Image source={{ uri: cloudinaryImageUrl(url, width <= 120 ? 120 : 800) }} contentFit="cover" transition={150} style={{ width: '100%', height: '100%' }} /> : <Text style={{ fontSize: Math.max(20, width * 0.48), color: colors.gray500 }}>🚌</Text>}
  </View>;
}

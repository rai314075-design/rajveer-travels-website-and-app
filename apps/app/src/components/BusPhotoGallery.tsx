import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { cloudinaryImageUrl, type BusImage } from '@rajveer/shared';
import { colors, radius } from '@/lib/theme';

export function BusPhotoGallery({ images, busName }: { images: BusImage[]; busName: string }) {
  const { width, height } = useWindowDimensions();
  const [selected, setSelected] = useState<BusImage | null>(null);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const gallery = useMemo(() => [...images].sort((a, b) => Number(b.isCover) - Number(a.isCover)), [images]);
  if (!gallery.length) return <View accessibilityLabel="Bus photo unavailable" style={{ width: '100%', height: 180, aspectRatio: 16 / 9, borderRadius: radius.lg, backgroundColor: colors.gray100, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 36, color: colors.gray500 }}>🚌</Text></View>;
  const cardWidth = Math.max(220, Math.min(width - 48, 800));

  return <>
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.gray950, fontWeight: '700' }}>Bus photos</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={cardWidth + 12} decelerationRate="fast" contentContainerStyle={{ gap: 12 }}>
        {gallery.map((image, index) => <Pressable key={image.publicId ?? image.url} onPress={() => setSelected(image)} accessibilityRole="button" accessibilityLabel={`Open ${image.label} photo`} style={{ width: cardWidth, height: 180, aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: radius.lg, backgroundColor: colors.gray100 }}>
          {!loaded[image.url] && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.brand600} /></View>}
          <Image source={{ uri: cloudinaryImageUrl(image.url, 800) }} contentFit="cover" transition={180} onLoad={() => setLoaded((current) => ({ ...current, [image.url]: true }))} style={{ width: '100%', height: '100%' }} />
          <View style={{ position: 'absolute', bottom: 12, left: 12, borderRadius: 999, backgroundColor: '#000000aa', paddingHorizontal: 12, paddingVertical: 7 }}>
            <Text style={{ color: colors.white, fontSize: 12, fontWeight: '600' }}>{image.label}{image.isCover ? ' · Cover' : ''}{` · ${index + 1}/${gallery.length}`}</Text>
          </View>
        </Pressable>)}
      </ScrollView>
    </View>
    <Modal visible={Boolean(selected)} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
      <View style={{ flex: 1, backgroundColor: '#000000f5', justifyContent: 'center' }}>
        <Pressable onPress={() => setSelected(null)} accessibilityRole="button" accessibilityLabel="Close photo" style={{ position: 'absolute', top: 54, right: 20, zIndex: 2, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#ffffff30' }}>
          <Text style={{ color: colors.white, fontWeight: '700' }}>Close</Text>
        </Pressable>
        {selected && <>
          <Image source={{ uri: cloudinaryImageUrl(selected.url, 1600) }} contentFit="contain" transition={180} style={{ width, height: height * 0.76 }} accessibilityLabel={`${busName} ${selected.label} photo`} />
          <Text style={{ color: colors.white, textAlign: 'center', marginTop: 12, fontWeight: '600' }}>{selected.label}{selected.isCover ? ' · Cover photo' : ''}</Text>
          {gallery.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ justifyContent: 'center', gap: 10, padding: 20 }}>
            {gallery.map((image) => <Pressable key={image.publicId ?? image.url} onPress={() => setSelected(image)} accessibilityLabel={`Show ${image.label} photo`} style={{ width: 56, height: 56, overflow: 'hidden', borderWidth: selected.url === image.url ? 2 : 0, borderColor: colors.white, borderRadius: 8 }}>
              <Image source={{ uri: cloudinaryImageUrl(image.url, 120) }} contentFit="cover" style={{ width: '100%', height: '100%' }} />
            </Pressable>)}
          </ScrollView>}
        </>}
      </View>
    </Modal>
  </>;
}

export function BusPhotoGalleryPlaceholder() {
  return <View accessibilityLabel="Loading bus photos" style={{ width: '100%', height: 180, aspectRatio: 16 / 9, borderRadius: radius.lg, backgroundColor: colors.gray100, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.brand600} /></View>;
}

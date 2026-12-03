import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import { legalLinks } from '@/lib/legalContent';

export function LegalFooter() {
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.gray200, paddingTop: 18, gap: 12 }}>
      <Text style={{ color: colors.gray600, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' }}>
        Company & policies
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        {legalLinks.map((link) => (
          <Pressable
            key={link.href}
            accessibilityRole="link"
            onPress={() => router.push(link.href)}
            hitSlop={6}
          >
            <Text style={{ color: colors.brand700, fontSize: 13, fontWeight: '600' }}>{link.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: colors.gray500, fontSize: 12 }}>Rajveer Travels · Bus ticket booking across India.</Text>
    </View>
  );
}

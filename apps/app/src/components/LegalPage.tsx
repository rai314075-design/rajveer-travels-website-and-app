import { useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { Card, Eyebrow, Heading, Screen } from '@/components/ui';
import { LegalFooter } from '@/components/LegalFooter';
import { legalPages, type LegalAction, type LegalPageSlug } from '@/lib/legalContent';
import { colors } from '@/lib/theme';

function ActionLink({ action }: { action: LegalAction }) {
  const [opening, setOpening] = useState(false);

  const open = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await Linking.openURL(action.url);
    } catch {
      Alert.alert('Unable to open link', `Please use this contact detail instead: ${action.label}`);
    } finally {
      setOpening(false);
    }
  };

  return (
    <Pressable
      accessibilityRole="link"
      disabled={opening}
      onPress={() => void open()}
      style={({ pressed }) => ({ opacity: opening ? 0.6 : pressed ? 0.75 : 1 })}
    >
      <Text style={{ color: colors.brand700, fontWeight: '700', textDecorationLine: 'underline' }}>{action.label}</Text>
    </Pressable>
  );
}

export function LegalPage({ page }: { page: LegalPageSlug }) {
  const content = legalPages[page];

  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <Eyebrow>Rajveer Travels</Eyebrow>
        <Heading>{content.title}</Heading>
        <Text style={{ color: colors.gray600, fontSize: 15, lineHeight: 23 }}>{content.introduction}</Text>
      </View>

      {content.sections.map((section) => (
        <Card key={section.title}>
          <Text style={{ color: colors.gray950, fontSize: 17, fontWeight: '700' }}>{section.title}</Text>
          {section.paragraphs?.map((paragraph) => (
            <Text key={paragraph} style={{ color: colors.gray600, fontSize: 14, lineHeight: 22 }}>{paragraph}</Text>
          ))}
          {section.bullets?.map((bullet) => (
            <View key={bullet} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <Text style={{ color: colors.brand700, fontSize: 16, lineHeight: 22 }}>•</Text>
              <Text style={{ flex: 1, color: colors.gray600, fontSize: 14, lineHeight: 22 }}>{bullet}</Text>
            </View>
          ))}
          {section.actions?.length ? (
            <View style={{ gap: 8 }}>
              {section.actions.map((action) => <ActionLink key={action.url} action={action} />)}
            </View>
          ) : null}
        </Card>
      ))}

      <LegalFooter />
    </Screen>
  );
}

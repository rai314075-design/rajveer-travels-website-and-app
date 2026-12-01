import { useState } from 'react';
import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { GoogleButton } from './GoogleButton';
import { Button, Card, Heading, Notice } from './ui';
import { colors } from '@/lib/theme';

export function LoginPrompt({ title, subtitle }: { title?: string; subtitle?: string }) {
  const t = useT();
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const startGoogleSignIn = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: 12 }}>
      <Heading>{title ?? t('guestTitle')}</Heading>
      <Text style={{ color: colors.gray500, lineHeight: 20 }}>{subtitle ?? t('guestSub')}</Text>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <View style={{ gap: 8 }}>
        <Button title={t('login')} disabled={busy} onPress={() => router.push('/login')} />
        <Button title={t('register')} variant="outline" disabled={busy} onPress={() => router.push('/register')} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.gray200 }} />
          <Text style={{ color: colors.gray500, fontSize: 12 }}>{t('orContinueWith')}</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.gray200 }} />
        </View>
        <GoogleButton title={t('continueGoogle')} loading={busy} onPress={() => void startGoogleSignIn()} />
      </View>
    </Card>
  );
}

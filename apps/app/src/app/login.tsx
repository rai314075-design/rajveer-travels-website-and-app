import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { AuthHeader } from '@/components/AuthHeader';
import { GoogleButton } from '@/components/GoogleButton';
import { Button, Card, Field, Notice, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';

export default function Login() {
  const t = useT();
  const { signInWithEmail, signInWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const start = async (action: () => Promise<void | boolean>, returnToHome = false) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await action();
      if (returnToHome && result === false) return;
      // Deep-link callbacks can replace the callback screen with the home tabs
      // before the browser promise resolves. Going back here would reopen login.
      if (returnToHome) router.replace('/(tabs)/index');
      else if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/index');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AuthHeader title={t('welcomeBack')} subtitle={t('loginSub')} brand={t('brand')} action={t('bookABus')} />
      <Card style={{ gap: 14, padding: 20, borderRadius: 20 }}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Field
          label={t('email')}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          editable={!busy}
        />
        <Field
          label={t('password')}
          value={password}
          onChangeText={setPassword}
          placeholder="Enter your password"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          editable={!busy}
        />
        <Button
          title={busy ? t('loggingIn') : t('login')}
          loading={busy}
          disabled={!email.trim() || !password}
          onPress={() => void start(() => signInWithEmail(email, password))}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.gray200 }} />
          <Text style={{ color: colors.gray500, fontSize: 12 }}>{t('orContinueWith')}</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.gray200 }} />
        </View>
        <GoogleButton title={t('continueGoogle')} loading={busy} onPress={() => {
          if (__DEV__) console.info('[AUTH SCREEN] Login: Google sign-in tapped');
          void start(signInWithGoogle, true);
        }} />
        <View style={{ height: 1, backgroundColor: colors.gray200, marginVertical: 2 }} />
        <Pressable accessibilityRole="button" onPress={() => router.replace('/register')} style={{ paddingVertical: 4 }}>
          <Text style={{ textAlign: 'center', color: colors.gray600 }}>
            {t('noAccount')} <Text style={{ color: colors.brand600, fontWeight: '600' }}>{t('register')}</Text>
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push('/conductor/login')} style={{ paddingVertical: 4 }}>
          <Text style={{ textAlign: 'center', color: colors.gray600 }}>Conductor? <Text style={{ color: colors.brand600, fontWeight: '600' }}>Sign in here</Text></Text>
        </Pressable>
      </Card>
      <View style={{ alignItems: 'center', paddingHorizontal: 16 }}>
        <Text style={{ color: colors.gray500, fontSize: 12, textAlign: 'center', lineHeight: 18 }}>{t('authBookingHint')}</Text>
      </View>
    </Screen>
  );
}

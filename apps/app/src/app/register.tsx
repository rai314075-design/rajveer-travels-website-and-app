import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { AuthHeader } from '@/components/AuthHeader';
import { GoogleButton } from '@/components/GoogleButton';
import { Button, Card, Field, Notice, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';

export default function Register() {
  const t = useT();
  const { registerWithEmail, signInWithGoogle } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [didSubmit, setDidSubmit] = useState(false);
  const passwordInvalid = password.length > 0 && password.length < 8;
  const missingFields = didSubmit && (!name.trim() || !email.trim() || !password);

  const start = async (action: () => Promise<void | boolean>, validateRegistration = false, returnToHome = false) => {
    if (busy) return;
    setError('');
    if (validateRegistration) {
      setDidSubmit(true);
      if (!name.trim() || !email.trim() || !password || password.length < 8) return;
    }
    setBusy(true);
    try {
      const result = await action();
      if (returnToHome && result === false) return;
      // Google sign-in may already have replaced the deep-link callback with
      // the home tabs; never let the registration screen navigate back over it.
      if (returnToHome) router.replace('/(tabs)/index');
      else if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/index');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  const submitRegistration = () => registerWithEmail({ name, email, password, phone });

  return (
    <Screen>
      <AuthHeader title={t('createAccount')} subtitle={t('createSub')} brand={t('brand')} action={t('bookABus')} />
      <Card style={{ gap: 14, padding: 20, borderRadius: 20 }}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {missingFields ? <Notice tone="error">{t('fillAll')}</Notice> : null}
        <Field
          label={t('name')}
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          editable={!busy}
        />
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
          placeholder="At least 8 characters"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          editable={!busy}
          error={passwordInvalid ? t('passwordMin') : undefined}
        />
        <Field
          label={t('phoneOptional')}
          value={phone}
          onChangeText={setPhone}
          placeholder="+91 98765 43210"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          editable={!busy}
        />
        <Button
          title={busy ? t('creating') : t('register')}
          loading={busy}
          onPress={() => void start(submitRegistration, true)}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.gray200 }} />
          <Text style={{ color: colors.gray500, fontSize: 12 }}>{t('orSignUpWith')}</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.gray200 }} />
        </View>
        <GoogleButton title={t('continueGoogle')} loading={busy} onPress={() => {
          if (__DEV__) console.info('[AUTH SCREEN] Register: Google sign-in tapped');
          void start(signInWithGoogle, false, true);
        }} />
        <View style={{ height: 1, backgroundColor: colors.gray200, marginVertical: 2 }} />
        <Pressable accessibilityRole="button" onPress={() => router.replace('/login')} style={{ paddingVertical: 4 }}>
          <Text style={{ textAlign: 'center', color: colors.gray600 }}>
            {t('haveAccount')} <Text style={{ color: colors.brand600, fontWeight: '600' }}>{t('login')}</Text>
          </Text>
        </Pressable>
      </Card>
      <View style={{ alignItems: 'center', paddingHorizontal: 16 }}>
        <Text style={{ color: colors.gray500, fontSize: 12, textAlign: 'center', lineHeight: 18 }}>{t('authBookingHint')}</Text>
      </View>
    </Screen>
  );
}

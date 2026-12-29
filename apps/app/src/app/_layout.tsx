import { Stack, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import * as Linking from 'expo-linking';
import NetInfo from '@react-native-community/netinfo';
import { StatusBar } from 'expo-status-bar';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, hasConductorAccess, useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { Provider } from 'react-redux';
import { store } from '@/lib/store';
import { logRedactedError } from '@rajveer/shared';
import * as WebBrowser from 'expo-web-browser';
import * as Notifications from 'expo-notifications';

WebBrowser.maybeCompleteAuthSession();

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
Sentry.init({
  dsn: sentryDsn,
  enabled: Boolean(sentryDsn),
  tracesSampleRate: Number(process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0.1'),
  sendDefaultPii: false,
});

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } });

function redactAuthUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    for (const key of ['code', 'state', 'access_token', 'refresh_token']) {
      if (parsed.searchParams.has(key)) parsed.searchParams.set(key, '[REDACTED]');
    }
    return parsed.toString();
  } catch {
    return '[unparseable URL]';
  }
}

onlineManager.setEventListener((setOnline) => NetInfo.addEventListener((state) => setOnline(Boolean(state.isConnected))));

function RefreshOnFocus() {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void queryClient.invalidateQueries({ queryKey: ['tickets'] });
    });
    return () => subscription.remove();
  }, []);
  return null;
}

function CancellationPushNavigation() {
  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['tickets'] });
    });
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      const link = response.notification.request.content.data?.link;
      if (typeof link === 'string' && link.startsWith('/ticket/')) router.push(link as '/ticket/[id]');
      if (typeof link === 'string' && link.startsWith('/conductor/my-trips/')) router.push(link as '/conductor/my-trips/[id]');
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['tickets'] });
    });
    return () => { received.remove(); tapped.remove(); };
  }, []);
  return null;
}

function AuthDeepLinkDiagnostics() {
  useEffect(() => {
    let active = true;
    void Linking.getInitialURL().then((url) => {
      if (active && __DEV__) console.info('[AUTH LINK] Initial URL', redactAuthUrl(url));
    }).catch((error: unknown) => {
      if (__DEV__) logRedactedError('[AUTH LINK] Could not read initial URL', error);
    });
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (__DEV__) console.info('[AUTH LINK] URL event', redactAuthUrl(url));
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return null;
}

function RootStack() {
  const { ready, user } = useAuth();
  const t = useT();
  const launchRedirectHandled = useRef(false);
  const [launchRedirectComplete, setLaunchRedirectComplete] = useState(false);

  useEffect(() => {
    if (!ready || launchRedirectHandled.current) return;
    // Consume this check once per app launch. Returning to the tabs later won't
    // trigger another redirect to the conductor dashboard.
    launchRedirectHandled.current = true;
    if (hasConductorAccess(user?.role)) router.replace('/conductor');
    setLaunchRedirectComplete(true);
  }, [ready, user?.role]);

  if (!ready || !launchRedirectComplete) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.gray950, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.brand600} size="large" />
      </View>
    );
  }
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.gray950 },
        headerTintColor: colors.white,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: colors.gray50 },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="about" options={{ title: 'About Us' }} />
      <Stack.Screen name="contact" options={{ title: 'Contact Us' }} />
      <Stack.Screen name="privacy-policy" options={{ title: 'Privacy Policy' }} />
      <Stack.Screen name="terms" options={{ title: 'Terms & Conditions' }} />
      <Stack.Screen name="refund-policy" options={{ title: 'Cancellation & Refunds' }} />
      <Stack.Screen name="search" options={{ title: t('bookABus') }} />
      <Stack.Screen name="trip/[id]" options={{ title: t('tripTitle') }} />
      <Stack.Screen name="ticket/[id]" options={{ title: 'Ticket' }} />
      <Stack.Screen name="login" options={{ title: t('login') }} />
      <Stack.Screen name="register" options={{ title: t('register') }} />
      <Stack.Screen name="auth/callback" options={{ title: t('login') }} />
      <Stack.Screen name="auth/logout" options={{ headerShown: false }} />
      <Stack.Screen name="notifications" options={{ title: t('notifications') }} />
      <Stack.Screen name="conductor" options={{ headerShown: false }} />
    </Stack>
  );
}

function RootLayout() {
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <RefreshOnFocus />
        <CancellationPushNavigation />
        <AuthDeepLinkDiagnostics />
        <AuthProvider>
          <StatusBar style="light" />
          <RootStack />
        </AuthProvider>
      </QueryClientProvider>
    </Provider>
  );
}

export default Sentry.wrap(RootLayout);

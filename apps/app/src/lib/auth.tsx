import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo } from "react";
import Constants, { AppOwnership, ExecutionEnvironment } from "expo-constants";
import * as Linking from "expo-linking";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { UserResponseSchema, type AuthUser, type UserResponse, clearAuth, setReady, setUser } from "@rajveer/shared";
import { api, ApiError, loadToken, setToken, setUnauthorizedHandler } from "./api";
import { API_URL } from "./config";
import type { RootState } from "./store";

WebBrowser.maybeCompleteAuthSession();

// Remove credentials saved by the retired direct-to-Auth0 mobile flow.
const LEGACY_AUTH0_REFRESH_KEY = "rajveer_auth0_refresh_token";
const LEGACY_AUTH0_EXPIRY_KEY = "rajveer_auth0_access_expires_at";
const LEGACY_PENDING_AUTH_KEY = "rajveer_auth0_pending_pkce";
const PENDING_AUTH_KEY = "rajveer_mobile_auth_pending";
const inFlightExchanges = new Map<string, Promise<void>>();
const completedCodes = new Set<string>();

function redactAuthCallbackUrl(url: string): { url: string; hasCode: boolean } {
  try {
    const safeUrl = new URL(url);
    const hasCode = safeUrl.searchParams.has("code");
    for (const key of ["code", "state", "access_token", "refresh_token"]) {
      if (safeUrl.searchParams.has(key)) safeUrl.searchParams.set(key, "[REDACTED]");
    }
    return { url: safeUrl.toString(), hasCode };
  } catch {
    return { url: "[unparseable URL]", hasCode: false };
  }
}

type PendingAuth = { createdAt: number };

interface AuthValue {
  user: AuthUser | null;
  ready: boolean;
  canBook: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (input: { name: string; email: string; password: string; phone?: string }) => Promise<void>;
  signInWithGoogle: () => Promise<boolean | void>;
  completeGoogleSignIn: (code: string) => Promise<void>;
  completeAuthCallback: (url: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

function queryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function createMobileReturnUrl(path: "auth/callback" | "auth/logout"): Promise<string> {
  const initialUrl = await Linking.getInitialURL();
  let initialLink: URL | null = null;
  try {
    if (initialUrl) initialLink = new URL(initialUrl);
  } catch {
    initialLink = null;
  }
  const isExpoGo =
    // Use stable runtime metadata. The initial URL is a one-shot Metro launch
    // URL and can be null after returning from the browser, so it must not
    // decide whether this runtime uses Expo Go or the installed app scheme.
    Constants.expoGoConfig != null ||
    Constants.expoVersion != null ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === AppOwnership.Expo;
  if (isExpoGo) {
    // Use the host that actually launched Expo Go; createURL can lack it when
    // Expo Go has no current dev-server manifest in Constants.
    const configuredHost = Constants.expoConfig?.hostUri;
    const hostCandidates = [initialLink?.host, configuredHost, Constants.linkingUri].filter(
      (host): host is string => Boolean(host),
    );
    for (const host of hostCandidates) {
      try {
        const parsedHost = new URL(host.includes("://") ? host : `exp://${host}`);
        if (parsedHost.protocol === "exp:" && parsedHost.hostname && parsedHost.port) {
          return `exp://${parsedHost.host}/--/${path}`;
        }
      } catch {
        // Try the next known Expo Go host.
      }
    }
    throw new Error("Could not find the Expo Go development-server address. Reopen the app from the current Expo QR code.");
  }
  return Linking.createURL(path);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const user = useSelector((state: RootState) => state.auth.user);
  const ready = useSelector((state: RootState) => state.auth.ready);
  const clearSession = useCallback(async () => {
    await Promise.all([
      setToken(null),
      SecureStore.deleteItemAsync(LEGACY_AUTH0_REFRESH_KEY),
      SecureStore.deleteItemAsync(LEGACY_AUTH0_EXPIRY_KEY),
      SecureStore.deleteItemAsync(LEGACY_PENDING_AUTH_KEY),
      SecureStore.deleteItemAsync(PENDING_AUTH_KEY),
    ]);
    completedCodes.clear();
    dispatch(clearAuth());
    queryClient.clear();
  }, [dispatch, queryClient]);

  const refresh = useCallback(async (options?: { throwOnUnauthorized?: boolean; registerPushToken?: boolean }) => {
    try {
      const data = await api<UserResponse>("/api/me", { schema: UserResponseSchema });
      dispatch(setUser(data.user as AuthUser));
      if (data.token) await setToken(data.token);
      if (options?.registerPushToken === false) return;
      if (Constants.appOwnership === AppOwnership.Expo || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
      try {
        const Notifications = await import("expo-notifications");
        const permissions = await Notifications.getPermissionsAsync();
        const finalPermissions = permissions.status === "granted" ? permissions : await Notifications.requestPermissionsAsync();
        if (finalPermissions.status !== "granted") return;
        const token = (await Notifications.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId })).data;
        const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web";
        await api("/api/notifications/push-token", { method: "POST", body: { token, platform } });
      } catch {
        // Push notifications are optional and must not block sign-in.
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        if (options?.throwOnUnauthorized) throw new Error("Sign-in succeeded, but the API did not accept the session. Please try again.");
      }
      if (options?.throwOnUnauthorized) throw error;
    }
  }, [dispatch]);

  const userId = user?.id;
  useEffect(() => {
    if (!ready || !userId) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh({ registerPushToken: false });
    });
    return () => subscription.remove();
  }, [ready, userId, refresh]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const response = await api<{ token: string }>("/api/login", {
      method: "POST",
      body: { email: email.trim().toLowerCase(), password },
    });
    if (!response.token) throw new Error("The server did not return a sign-in session.");
    await Promise.all([
      SecureStore.deleteItemAsync(LEGACY_AUTH0_REFRESH_KEY),
      SecureStore.deleteItemAsync(LEGACY_AUTH0_EXPIRY_KEY),
      SecureStore.deleteItemAsync(LEGACY_PENDING_AUTH_KEY),
      SecureStore.deleteItemAsync(PENDING_AUTH_KEY),
    ]);
    await setToken(response.token);
    await refresh({ throwOnUnauthorized: true });
  }, [refresh]);

  const registerWithEmail = useCallback(async (input: { name: string; email: string; password: string; phone?: string }) => {
    await api("/api/register", {
      method: "POST",
      body: {
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        password: input.password,
        ...(input.phone?.trim() ? { phone: input.phone.replace(/[^\d+]/g, "") } : {}),
      },
    });
    await signInWithEmail(input.email, input.password);
  }, [signInWithEmail]);

  const completeGoogleSignIn = useCallback(async (code: string) => {
    if (!code) throw new Error("The website did not return a sign-in code.");
    if (code && completedCodes.has(code)) return;
    const pendingValue = await SecureStore.getItemAsync(PENDING_AUTH_KEY);
    if (!pendingValue) throw new Error("This sign-in request expired. Please try again.");
    let pending: PendingAuth;
    try {
      pending = JSON.parse(pendingValue) as PendingAuth;
    } catch {
      await SecureStore.deleteItemAsync(PENDING_AUTH_KEY);
      throw new Error("This sign-in request expired. Please try again.");
    }
    if (typeof pending?.createdAt !== "number" || Date.now() - pending.createdAt > 10 * 60 * 1000) {
      await SecureStore.deleteItemAsync(PENDING_AUTH_KEY);
      throw new Error("This sign-in request expired. Please try again.");
    }
    const existing = inFlightExchanges.get(code);
    if (existing) return existing;

    const exchange = (async () => {
      const result = await api<{ token: string }>("/api/mobile/auth/exchange", {
        method: "POST",
        body: { code },
      });
      if (!result.token) throw new Error("The website did not return a mobile session.");
      await Promise.all([
        SecureStore.deleteItemAsync(LEGACY_AUTH0_REFRESH_KEY),
        SecureStore.deleteItemAsync(LEGACY_AUTH0_EXPIRY_KEY),
        SecureStore.deleteItemAsync(PENDING_AUTH_KEY),
      ]);
      await setToken(result.token);
      await refresh({ throwOnUnauthorized: true });
      completedCodes.add(code);
      if (__DEV__) console.info("[AUTH] Mobile bridge exchange completed");
    })();
    inFlightExchanges.set(code, exchange);
    try {
      await exchange;
    } finally {
      inFlightExchanges.delete(code);
    }
  }, [refresh]);

  const completeAuthCallback = useCallback(async (url: string) => {
    if (__DEV__) {
      const debugCallback = redactAuthCallbackUrl(url);
      console.info("[AUTH CALLBACK] URL", debugCallback.url);
      console.info("[AUTH CALLBACK] CODE", debugCallback.hasCode ? "[REDACTED: received]" : "missing");
    }
    const params = Linking.parse(url).queryParams ?? {};
    const code = queryValue(params.code);
    const authError = queryValue(params.error_description) ?? queryValue(params.error);
    if (authError) {
      await SecureStore.deleteItemAsync(PENDING_AUTH_KEY);
      throw new Error(authError);
    }
    if (!code) throw new Error("The website did not return a sign-in code.");
    await completeGoogleSignIn(code);
  }, [completeGoogleSignIn]);

  const startAuth = useCallback(async () => {
    // Build the link at tap time so Expo Go uses its current dev-server URL.
    const redirectUri = await createMobileReturnUrl("auth/callback");
    await SecureStore.setItemAsync(PENDING_AUTH_KEY, JSON.stringify({
      createdAt: Date.now(),
    } satisfies PendingAuth));
    const loginUrl = new URL("/api/auth/login", API_URL);
    loginUrl.searchParams.set("method", "google");
    loginUrl.searchParams.set("client", "mobile");
    loginUrl.searchParams.set("appReturnUri", redirectUri);
    if (Platform.OS === "android") loginUrl.searchParams.set("platform", "android");
    if (__DEV__) {
      console.info("[AUTH] Mobile app return target selected", {
        appReturnScheme: Linking.parse(redirectUri).scheme,
        expoGoConfigPresent: Constants.expoGoConfig != null,
        expoVersion: Constants.expoVersion ?? "not-expo-go",
        executionEnvironment: Constants.executionEnvironment,
      });
    }
    // Keep the browser flow attached to the app for both Expo Go (exp://) and
    // installed builds (rajveertravels://), so the redirect completes the login
    // action instead of leaving the user on the website callback page.
    const result = await WebBrowser.openAuthSessionAsync(loginUrl.toString(), redirectUri);
    if (result.type !== "success") {
      if (__DEV__) console.info("[AUTH] Google browser session ended without a callback", { type: result.type });
      await SecureStore.deleteItemAsync(PENDING_AUTH_KEY);
      return false;
    }
    if (__DEV__) console.info("[AUTH] Google browser returned to the app");
    await completeAuthCallback(result.url);
    return true;
  }, [completeAuthCallback]);

  const signOut = useCallback(async () => {
    try {
      if (Constants.appOwnership !== AppOwnership.Expo && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient) {
        const Notifications = await import("expo-notifications");
        const token = (await Notifications.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId })).data;
        await api("/api/notifications/push-token", { method: "DELETE", body: { token } });
      }
    } catch {
      // Push-token cleanup is best effort; local sign-out must continue.
    }
    try {
      await api("/api/logout", { method: "POST" });
    } catch {
      // Server revocation is best effort; local sign-out must continue.
    }
    await clearSession();
    try {
      const logoutUri = await createMobileReturnUrl("auth/logout");
      const logoutUrl = new URL("/api/auth/logout", API_URL);
      logoutUrl.searchParams.set("client", "mobile");
      logoutUrl.searchParams.set("appReturnUri", logoutUri);
      await Linking.openURL(logoutUrl.toString());
    } catch {
      // The app session is already cleared; browser logout is best effort.
      return;
    }
  }, [clearSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => { void clearSession(); });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await loadToken();
        await Promise.all([
          SecureStore.deleteItemAsync(LEGACY_AUTH0_REFRESH_KEY),
          SecureStore.deleteItemAsync(LEGACY_AUTH0_EXPIRY_KEY),
          SecureStore.deleteItemAsync(LEGACY_PENDING_AUTH_KEY),
        ]);
        if (token) await refresh();
      } catch {
        // Keep offline users' local session until the API can validate it.
      } finally {
        if (active) dispatch(setReady(true));
      }
    })();
    return () => { active = false; };
  }, [dispatch, refresh]);

  const value = useMemo<AuthValue>(() => ({
    user,
    ready,
    canBook: Boolean(user?.phoneVerified && user?.emailVerified),
    signInWithEmail,
    registerWithEmail,
    signInWithGoogle: () => startAuth(),
    completeGoogleSignIn,
    completeAuthCallback,
    signOut,
    refresh: () => refresh(),
  }), [user, ready, startAuth, completeGoogleSignIn, completeAuthCallback, signInWithEmail, registerWithEmail, signOut, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}

export function hasConductorAccess(role: AuthUser["role"] | null | undefined): boolean {
  return role === "CONDUCTOR" || role === "SUPER_ADMIN";
}

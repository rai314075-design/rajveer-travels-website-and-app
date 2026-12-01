# Rajveer Travels mobile app

Expo and React Native client for the Rajveer Travels monorepo. The app uses the Next.js API in `apps/website` and the shared workspace package.

## Run from the repository root

```powershell
pnpm install
pnpm dev
```

To start only the mobile app:

```powershell
pnpm --filter rajveer-travels-app dev
```

Expo automatically selects an available Metro port, so another project using 8081 or 8082 will not block startup. Open the QR code from the current Expo terminal after starting the app; an already-open app can keep trying to connect to an old Metro URL.

The development command starts the custom-scheme development build, which is required for OAuth to return to the existing app without asking Expo Go to relaunch the Metro bundle. Install the Android development build once with `pnpm --filter rajveer-travels-app exec expo run:android`; for subsequent runs, use `pnpm --filter rajveer-travels-app dev` and open Rajveer Travels (the development build), not Expo Go. You can explicitly pass `--go` to run Expo Go, but its `exp://.../--/auth/callback` return URL can reload the app and Metro during OAuth.

The native Razorpay SDK also requires a development or production build; it is not included in Expo Go. Rebuild the app after changing native dependencies or `app.json`. Expo Go continues to use the hosted checkout fallback.

Administrators can open **Settings → Admin console** to manage buses, routes, seat layouts, and trips. These screens use the same website API and database, so changes appear in the website admin panel too. Administrators and conductors can scan signed ticket QR codes and board passengers; manual check-in requires a trip and a recorded reason. Camera scanning uses `expo-camera`, so rebuild the native app after installing it or changing its permission config.

Set `EXPO_PUBLIC_API_URL` in `apps/app/.env` to the website API base URL. For a physical device on the same Wi-Fi, use your computer's LAN IPv4 address and the website's development port, for example `http://192.168.1.5:5000`. Do not use `localhost` from a phone. The template is in `.env.example`.

If Expo Go advertises `127.0.0.1` or `localhost` in its QR/manifest on Windows, set `REACT_NATIVE_PACKAGER_HOSTNAME` to the same LAN IPv4 address in `apps/app/.env.local`. Expo requires non-public environment variables to use a `.local` env file.

## Checks

```powershell
pnpm --filter rajveer-travels-app typecheck
pnpm --filter rajveer-travels-app lint
```

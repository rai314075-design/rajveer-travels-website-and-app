# Next 15 upgrade planning

The current website is on Next.js 14.2.35. The audit still reports these 26 Next.js advisories; all listed patched ranges begin in Next 15, so none is fixed by the current 14.2.x line. Treat these as minimum patched versions, then re-audit the selected Next 15 release before upgrading.

| Advisory | Minimum patched Next | Affected feature |
| --- | --- | --- |
| 1112593 | 15.5.10 | Image Optimizer DoS via `remotePatterns` |
| 1112653 | 15.0.8 | Request deserialization DoS in React Server Components |
| 1114897 | 15.5.13 | HTTP request smuggling in rewrites |
| 1114940 | 15.5.14 | Unbounded `next/image` disk cache |
| 1116376 | 15.5.15 | Server Components DoS |
| 1117931 | 15.5.16 | Server Components DoS |
| 1118942 | 15.5.16 | Middleware/Proxy redirect cache poisoning |
| 1118944 | 15.5.16 | CSP nonce XSS in App Router |
| 1118946 | 15.5.16 | RSC cache-busting collision/cache poisoning |
| 1118948 | 15.5.16 | XSS involving `beforeInteractive` scripts |
| 1118952 | 15.5.16 | Image Optimization API DoS |
| 1118954 | 15.5.16 | SSRF through WebSocket upgrades |
| 1118958 | 15.5.16 | RSC response cache poisoning |
| 1118962 | 15.5.16 | Middleware bypass in Pages Router with i18n |
| 1124172 | 15.5.21 | App Router Server Actions DoS |
| 1124185 | 15.5.21 | SSRF in Server Actions on custom servers |
| 1124187 | 15.5.21 | Cache confusion for requests with bodies |
| 1124189 | 15.5.21 | Cache confusion with invalid UTF-8 request bodies |
| 1124191 | 15.5.21 | Unbounded Server Action payload on Edge runtime |
| 1124193 | 15.5.21 | SSRF in rewrites to attacker-controlled hosts |
| 1124197 | 15.5.21 | Disclosure of internal Server Function endpoints |
| 1193677 | 15.5.24 | Unauthenticated RCE on Windows-hosted servers |
| 1193733 | 15.5.24 | Image Optimization API RCE with AVIF |
| 1242817 | 15.5.28 | Image Optimization API RCE with SVG |
| 1242819 | 15.5.28 | App Router Server Actions DoS |
| 1248082 | 15.5.29 | Cross-client disclosure when forwarding fetched responses |

The codebase uses the App Router and middleware. Image optimization had been enabled with a wildcard HTTPS `remotePatterns`; it is now disabled via `images.unoptimized: true`. The code search found no `next/image` imports or `/_next/image` references in the website or Expo app. No rewrite config, Pages Router/i18n setup, `use server` actions, custom server, or app-level WebSocket handling was found. Recheck these assumptions and the advisory set during the dedicated Next 15 branch upgrade.

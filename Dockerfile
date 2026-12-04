FROM node:24-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="${PNPM_HOME}:${PATH}"
ENV DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build?schema=public"
ENV MONGODB_URI="mongodb://build:build@127.0.0.1:27017/build"

WORKDIR /workspace
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable \
    && corepack prepare pnpm@12.15.0 --activate

FROM base AS deps
COPY . .
RUN pnpm install --frozen-lockfile

FROM deps AS builder
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

ARG NEXT_PUBLIC_APP_URL=""
ARG NEXT_PUBLIC_REALTIME_URL=""
ARG NEXT_PUBLIC_FIREBASE_API_KEY=""
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=""
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID=""
ARG NEXT_PUBLIC_FIREBASE_APP_ID=""

ENV NEXT_PUBLIC_APP_URL="${NEXT_PUBLIC_APP_URL}"
ENV NEXT_PUBLIC_REALTIME_URL="${NEXT_PUBLIC_REALTIME_URL}"
ENV NEXT_PUBLIC_FIREBASE_API_KEY="${NEXT_PUBLIC_FIREBASE_API_KEY}"
ENV NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN="${NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN}"
ENV NEXT_PUBLIC_FIREBASE_PROJECT_ID="${NEXT_PUBLIC_FIREBASE_PROJECT_ID}"
ENV NEXT_PUBLIC_FIREBASE_APP_ID="${NEXT_PUBLIC_FIREBASE_APP_ID}"

# The workspace build script generates Prisma Client before building Next.js.
RUN pnpm --filter rajveer-travels build
RUN mkdir -p apps/website/public

FROM node:24-slim AS runner

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN groupadd --system --gid 1001 nextjs \
    && useradd --system --uid 1001 --gid nextjs nextjs

WORKDIR /app


# Keep the monorepo-relative paths emitted by Next.js standalone tracing.
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/website/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/website/.next/static ./apps/website/.next/static
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/website/public ./apps/website/public
COPY --from=builder --chown=nextjs:nextjs /workspace/apps/website/prisma ./apps/website/prisma
# Firebase Auth's server bundle requires undici at runtime, but standalone tracing
# does not reliably copy the pnpm-linked package.
COPY --from=builder --chown=nextjs:nextjs /workspace/node_modules/.pnpm/undici@6.19.7/node_modules/undici ./node_modules/undici

# Next.js standalone tracing can omit the Prisma Client WASM compiler.
RUN --mount=from=builder,source=/workspace/node_modules/.pnpm,target=/tmp/pnpm \
    set -eu; \
    copied=0; \
    for prisma_dir in /tmp/pnpm/*/node_modules/.prisma; do \
      [ -d "$prisma_dir" ] || continue; \
      if [ -f "$prisma_dir/client/query_compiler_bg.wasm" ]; then \
        rel="${prisma_dir#/tmp/pnpm/}"; \
        target="/app/node_modules/.pnpm/$rel"; \
        mkdir -p "$target"; \
        cp -R "$prisma_dir/." "$target/"; \
        test -f "$target/client/query_compiler_bg.wasm"; \
        copied=1; \
      fi; \
    done; \
    test "$copied" -eq 1 \
    && chown -R nextjs:nextjs /app/node_modules/.pnpm

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "apps/website/server.js"]

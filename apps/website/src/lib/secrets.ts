const STRONG_SECRET_NAMES = [
  "AUTH0_SECRET",
  "AUTH0_CLIENT_SECRET",
  "MOBILE_TOKEN_SECRET",
  "PAYMENT_CHECKOUT_SECRET",
  "TICKET_QR_SECRET",
  "CRON_SECRET",
  "UPSTASH_REDIS_REST_TOKEN",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
] as const;

const OPTIONAL_SECRET_NAMES = [
  "RESEND_API_KEY",
  "TWILIO_AUTH_TOKEN",
  "AWS_SECRET_ACCESS_KEY",
  "LEGACY_MOBILE_TOKEN_SECRET",
  "LEGACY_TICKET_QR_SECRET",
] as const;

const REQUIRED_PRODUCTION_VALUES = [
  "DATABASE_URL",
  "MONGODB_URI",
  "AUTH0_BASE_URL",
  "AUTH0_ISSUER_BASE_URL",
  "AUTH0_CLIENT_ID",
  "UPSTASH_REDIS_REST_URL",
  "RAZORPAY_KEY_ID",
  ...STRONG_SECRET_NAMES,
] as const;
const MAX_LEGACY_TOKEN_WINDOW_MS = 45 * 24 * 60 * 60 * 1000;

function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

function requireSecretValue(name: string): string {
  const value = process.env[name];
  if (!value || byteLength(value) < 32) {
    throw new Error(`${name} must be configured with at least 32 bytes.`);
  }
  return value;
}

/** Read an application signing secret and reject missing or weak values. */
export function getRequiredSecret(name: (typeof STRONG_SECRET_NAMES)[number]): string {
  return requireSecretValue(name);
}

export function getLegacyTokenSecret(name: "LEGACY_MOBILE_TOKEN_SECRET" | "LEGACY_TICKET_QR_SECRET"): string | null {
  const value = process.env[name];
  if (!value) return null;
  if (byteLength(value) < 32) throw new Error(`${name} must be at least 32 bytes.`);
  return value;
}

export function isLegacyTokenAcceptanceEnabled(): boolean {
  const deadline = process.env.LEGACY_TOKEN_ACCEPT_UNTIL;
  const deadlineTime = deadline ? Date.parse(deadline) : Number.NaN;
  return Number.isFinite(deadlineTime) && Date.now() < deadlineTime;
}

/** Fail deployment startup when production configuration is missing or weak. */
export function validateProductionSecrets(): void {
  const tokenSecretNames = ["MOBILE_TOKEN_SECRET", "PAYMENT_CHECKOUT_SECRET", "TICKET_QR_SECRET"] as const;
  const tokenSecrets = tokenSecretNames.map((name) => process.env[name]).filter((value): value is string => Boolean(value));
  const duplicatedTokenSecrets = new Set(tokenSecrets).size !== tokenSecrets.length;
  if (duplicatedTokenSecrets) {
    throw new Error("MOBILE_TOKEN_SECRET, PAYMENT_CHECKOUT_SECRET, and TICKET_QR_SECRET must all be different.");
  }
  if (process.env.NODE_ENV !== "production") return;

  const missing = REQUIRED_PRODUCTION_VALUES.filter((name) => !process.env[name]?.trim());
  const weak = STRONG_SECRET_NAMES.filter((name) => {
    const value = process.env[name];
    return Boolean(value && byteLength(value) < 32);
  });
  const weakOptional = OPTIONAL_SECRET_NAMES.filter((name) => {
    const value = process.env[name];
    return Boolean(value && byteLength(value) < 32);
  });
  const hasLegacyKey = OPTIONAL_SECRET_NAMES.some((name) => name.startsWith("LEGACY_") && process.env[name]);
  const legacyDeadline = process.env.LEGACY_TOKEN_ACCEPT_UNTIL;
  const legacyDeadlineTime = legacyDeadline ? Date.parse(legacyDeadline) : Number.NaN;
  const invalidLegacyDeadline = hasLegacyKey && (!Number.isFinite(legacyDeadlineTime) || legacyDeadlineTime > Date.now() + MAX_LEGACY_TOKEN_WINDOW_MS);

  if (missing.length || weak.length || weakOptional.length || invalidLegacyDeadline) {
    const problems = [
      ...(missing.length ? [`missing: ${missing.join(", ")}`] : []),
      ...((weak.length || weakOptional.length)
        ? [`under 32 bytes: ${[...weak, ...weakOptional].join(", ")}`]
        : []),
      ...(invalidLegacyDeadline ? ["LEGACY_TOKEN_ACCEPT_UNTIL must be a valid timestamp no more than 45 days ahead when a legacy token key is configured"] : []),
    ];
    throw new Error(`Invalid production environment (${problems.join("; ")}).`);
  }
}

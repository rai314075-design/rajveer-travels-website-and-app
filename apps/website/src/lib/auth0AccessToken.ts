import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let jwksIssuer = "";

function auth0Config() {
  const issuer = process.env.AUTH0_ISSUER_BASE_URL?.replace(/\/+$/, "");
  const audience = process.env.AUTH0_AUDIENCE?.trim();
  if (!issuer || !audience) return null;
  if (!jwks || jwksIssuer !== issuer) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
    jwksIssuer = issuer;
  }
  return { issuer: `${issuer}/`, audience: [audience, audience.replace(/\/+$/, "")], keys: jwks };
}

export async function verifyAuth0AccessToken(token: string): Promise<JWTPayload | null> {
  const config = auth0Config();
  if (!config) return null;
  try {
    const result = await jwtVerify(token, config.keys, {
      issuer: config.issuer,
      audience: config.audience,
      algorithms: ["RS256"],
    });
    return result.payload;
  } catch {
    return null;
  }
}

export async function fetchAuth0UserInfo(token: string): Promise<JWTPayload | null> {
  const config = auth0Config();
  if (!config) return null;
  try {
    const response = await fetch(`${config.issuer}/userinfo`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const profile: unknown = await response.json();
    return profile && typeof profile === "object" && "sub" in profile && typeof profile.sub === "string"
      ? profile as JWTPayload
      : null;
  } catch {
    return null;
  }
}

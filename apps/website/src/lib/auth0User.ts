import { prisma } from "@/lib/prisma";

const userSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  phoneVerified: true,
  emailVerified: true,
  language: true,
  role: true,
  isActive: true,
  bannedUntil: true,
} as const;

export type Auth0Profile = {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  phone_number?: unknown;
  phone_number_verified?: unknown;
};

export async function shouldBootstrapAdmin(email: string | null, emailVerified: boolean) {
  const configuredAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!emailVerified || !email || !configuredAdminEmail || email !== configuredAdminEmail) return false;
  return (await prisma.user.count({ where: { role: "ADMIN" } })) === 0;
}

export async function findAuth0UserBySub(sub: string) {
  // The original Auth0 subject column keeps website Google sign-in working
  // before the additive identity-link migration has been deployed.
  const legacyUser = await prisma.user.findUnique({ where: { auth0Id: sub }, select: userSelect });
  if (legacyUser) return legacyUser;

  try {
    const identity = await prisma.auth0Identity.findUnique({
      where: { auth0Id: sub },
      select: { user: { select: userSelect } },
    });
    return identity?.user ?? null;
  } catch {
    // The new table may not exist until its migration is deployed.
    return null;
  }
}

export async function resolveAuth0User(profile: Auth0Profile) {
  if (typeof profile.sub !== "string" || !profile.sub) return null;
  const sub = profile.sub;
  const email = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : null;
  const verifiedByAuth0 = profile.email_verified === true;
  const isConfiguredAdmin = await shouldBootstrapAdmin(email, verifiedByAuth0);
  const existingIdentity = await findAuth0UserBySub(sub);
  if (existingIdentity) {
    const data = {
      ...(verifiedByAuth0 && !existingIdentity.emailVerified ? { emailVerified: true } : {}),
      ...(isConfiguredAdmin ? { role: "ADMIN" as const } : {}),
    };
    if (Object.keys(data).length > 0) {
      return prisma.user.update({ where: { id: existingIdentity.id }, data, select: userSelect });
    }
    return existingIdentity;
  }

  if (email) {
    const existingEmailUser = await prisma.user.findUnique({
      where: { email },
      select: { ...userSelect, auth0Id: true },
    });
    if (existingEmailUser) {
      // Never merge identities unless Auth0 and the existing local account both
      // confirm ownership of the same normalized email address.
      if (!verifiedByAuth0 || !existingEmailUser.emailVerified) return null;
      try {
        await prisma.auth0Identity.create({ data: { auth0Id: sub, userId: existingEmailUser.id } });
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
          return findAuth0UserBySub(sub);
        }
        throw error;
      }
      if (!existingEmailUser.auth0Id) {
        await prisma.user.updateMany({ where: { id: existingEmailUser.id, auth0Id: null }, data: { auth0Id: sub } });
      }
      if (isConfiguredAdmin) {
        return prisma.user.update({
          where: { id: existingEmailUser.id },
          data: { role: "ADMIN", emailVerified: true },
          select: userSelect,
        });
      }
      return prisma.user.findUnique({ where: { id: existingEmailUser.id }, select: userSelect });
    }
  }

  const newEmail = email ?? `${sub.replace(/[^a-zA-Z0-9]/g, "_")}@auth0.local`;
  try {
    return await prisma.user.create({
      data: {
        auth0Id: sub,
        email: newEmail,
        name: typeof profile.name === "string" && profile.name.trim() ? profile.name.trim() : "Traveler",
        emailVerified: verifiedByAuth0,
        ...(typeof profile.phone_number === "string" ? { phone: profile.phone_number } : {}),
        phoneVerified: profile.phone_number_verified === true,
        role: isConfiguredAdmin ? "ADMIN" : "USER",
        auth0Identities: { create: { auth0Id: sub } },
      },
      select: userSelect,
    });
  } catch (error) {
    // Resolve a concurrent first sign-in by the identity subject; don't create a
    // second row or overwrite the existing user's data.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const bySub = await findAuth0UserBySub(sub);
      if (bySub) return bySub;
      if (email && verifiedByAuth0) return resolveAuth0User(profile);
      return null;
    }
    throw error;
  }
}

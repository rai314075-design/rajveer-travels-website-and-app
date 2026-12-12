const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

async function main() {
  const email = (process.env.MAIN_ADMIN_EMAIL || process.env.SUPER_ADMIN_EMAIL)?.trim().toLowerCase();
  if (!email) throw new Error("Set MAIN_ADMIN_EMAIL before seeding the main admin.");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const existingSuperAdminCount = await prisma.user.count({ where: { role: "SUPER_ADMIN" } });
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      if (!process.env.SUPER_ADMIN_PASSWORD || !process.env.SUPER_ADMIN_NAME) {
        throw new Error("For a new main admin, also set SUPER_ADMIN_NAME and SUPER_ADMIN_PASSWORD.");
      }
      user = await prisma.user.create({
        data: {
          email,
          name: process.env.SUPER_ADMIN_NAME.trim(),
          password: await bcrypt.hash(process.env.SUPER_ADMIN_PASSWORD, 12),
          emailVerified: true,
          role: "SUPER_ADMIN",
        },
      });
    } else {
      user = await prisma.user.update({ where: { id: user.id }, data: { role: "SUPER_ADMIN", isActive: true } });
    }

    // Only take ownership of rows that the migration could not assign to a
    // real account. Keep existing operators' resources under their owners.
    if (existingSuperAdminCount === 0) {
      await Promise.all([
        prisma.bus.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: user.id } }),
        prisma.route.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: user.id } }),
        prisma.vehicle.updateMany({ where: { ownerId: "system-owner-bootstrap" }, data: { ownerId: user.id } }),
      ]);
    }
    console.info(`Main admin seeded for ${email}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error("Set SUPER_ADMIN_EMAIL before seeding the main admin.");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    await prisma.$transaction(async (tx) => {
      const existingSuperAdminCount = await tx.user.count({ where: { role: "SUPER_ADMIN" } });
      let user = await tx.user.findUnique({ where: { email } });
      if (!user) {
        if (!process.env.SUPER_ADMIN_PASSWORD || !process.env.SUPER_ADMIN_NAME) {
          throw new Error("For a new main admin, also set SUPER_ADMIN_NAME and SUPER_ADMIN_PASSWORD.");
        }
        user = await tx.user.create({
          data: {
            email,
            name: process.env.SUPER_ADMIN_NAME.trim(),
            password: await bcrypt.hash(process.env.SUPER_ADMIN_PASSWORD, 12),
            emailVerified: true,
            role: "SUPER_ADMIN",
          },
        });
      } else {
        user = await tx.user.update({ where: { id: user.id }, data: { role: "SUPER_ADMIN", isActive: true } });
      }

      // The first seed transfers legacy resources to the seeded main admin.
      if (existingSuperAdminCount === 0) {
        await Promise.all([
          tx.bus.updateMany({ where: { ownerId: { not: user.id } }, data: { ownerId: user.id } }),
          tx.route.updateMany({ where: { ownerId: { not: user.id } }, data: { ownerId: user.id } }),
          tx.vehicle.updateMany({ where: { ownerId: { not: user.id } }, data: { ownerId: user.id } }),
        ]);
      }
    });
    console.info(`Main admin seeded for ${email}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

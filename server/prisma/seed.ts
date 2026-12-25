import path from "node:path";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const rootDir = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(rootDir, ".env.local") });
dotenv.config({ path: path.join(rootDir, ".env") });

const prisma = new PrismaClient();

async function main() {
  const oversPerInnings = Number(process.env.MATCH_OVERS ?? 5);

  const match = await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      title: "India vs Australia — Live Demo",
      teamA: "IND",
      teamB: "AUS",
      oversPerInnings: Number.isFinite(oversPerInnings) && oversPerInnings > 0 ? oversPerInnings : 5,
      status: "live",
      loopNumber: 1,
      currentInnings: 1,
      nextSeq: 1,
      battingTeam: "IND",
      bowlingTeam: "AUS",
    },
  });
  console.log(`Seeded match: ${match.id} (${match.title})`);

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME?.trim() || "Match Admin";

  if (adminEmail && adminPassword) {
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const admin = await prisma.user.upsert({
      where: { email: adminEmail },
      update: { name: adminName, passwordHash, role: "admin" },
      create: { email: adminEmail, name: adminName, passwordHash, role: "admin" },
    });
    console.log(`Seeded admin user: ${admin.email} (role=${admin.role})`);
  } else {
    console.log("Skipped admin seed (ADMIN_EMAIL / ADMIN_PASSWORD not set).");
  }
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

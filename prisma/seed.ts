/**
 * PatentPulse seed — accounts only.
 *
 * Case/party/patent data is NOT seeded: everything in the database comes
 * from the two free public APIs (CourtListener + USPTO PTAB), ingested on
 * demand when an admin clicks Refresh (filings from 2027-01-01 onward).
 *
 * Run: bun prisma/seed.ts   (or: bun run db:seed)
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  console.log("Seeding PatentPulse accounts…");

  // start from a clean slate (users, sessions and any stale data)
  await db.syncLog.deleteMany();
  await db.watchlistItem.deleteMany();
  await db.caseEvent.deleteMany();
  await db.casePatent.deleteMany();
  await db.caseLawFirm.deleteMany();
  await db.caseParty.deleteMany();
  await db.newsItem.deleteMany();
  await db.case.deleteMany();
  await db.patent.deleteMany();
  await db.lawFirm.deleteMany();
  await db.party.deleteMany();
  await db.session.deleteMany();
  await db.user.deleteMany();

  const { hashPassword } = await import("../src/lib/password");

  await db.user.create({
    data: {
      email: "admin@patentpulse.demo",
      name: "Admin",
      role: "ADMIN",
      passwordHash: hashPassword("Admin123!"),
    },
  });
  await db.user.create({
    data: {
      email: "demo@patentpulse.demo",
      name: "Demo User",
      role: "USER",
      passwordHash: hashPassword("Demo123!"),
    },
  });

  console.log("Seeded 2 accounts:");
  console.log("  admin@patentpulse.demo / Admin123!  (ADMIN — can run refreshes)");
  console.log("  demo@patentpulse.demo  / Demo123!   (USER)");
  console.log("No case data seeded — click Refresh in the admin console or Data Sources page to ingest from CourtListener + USPTO.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

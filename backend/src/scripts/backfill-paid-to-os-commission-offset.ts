import { prisma } from "../config/database.js";
import { backfillPaidToOsCommissionOffsets } from "../services/parcel.service.js";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const trackingNumbers = args.filter((arg) => arg !== "--dry-run");
  if (trackingNumbers.length === 0) throw new Error("Specify one or more tracking numbers to review and repair");
  const result = await backfillPaidToOsCommissionOffsets({
    ...(trackingNumbers.length ? { trackingNumbers } : {}), dryRun,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Backfill failed"}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

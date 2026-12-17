import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "../src/config/database.js";
import { previewManifestPdf } from "../src/services/manifest-import.service.js";
import { bulkCreateParcels } from "../src/services/operations.service.js";
import { extractPdfTextItems } from "../src/utils/pdf-text.js";
import { parseStructuredManifest } from "../src/utils/manifest-structured-parser.js";
import { syntheticManifest, syntheticRows } from "./helpers/synthetic-manifest.js";

const isolatedUrl = process.env.LOTAYA_URGENT_TEST_DATABASE_URL;
const suite = isolatedUrl ? describe : describe.skip;
suite("synthetic manifest import in disposable SQLite", () => {
  const actor = { id: "urgent-dispatcher", role: "DISPATCHER" };
  const batchId = "urgent-batch";
  beforeAll(async () => {
    if (!isolatedUrl || process.env.DATABASE_URL !== isolatedUrl ||
      !/^file:.*\/lotaya-urgent-verification-[^/]+\/urgent-test\.db$/.test(isolatedUrl)) throw new Error("Use the disposable urgent verification runner");
    await prisma.hub.create({ data: { id: "urgent-hub", name: "Test hub" } });
    await prisma.user.create({ data: { ...actor, email: "urgent@example.invalid", name: "Test", passwordHash: "test-only", hubId: "urgent-hub" } });
    await prisma.onlineShop.create({ data: { id: "urgent-shop", name: "Test shop" } });
    await prisma.regionState.create({ data: { id: "urgent-region", code: "URG-R", nameEn: "Test", nameMy: "စမ်းသပ်" } });
    await prisma.district.create({ data: { id: "urgent-district", code: "URG-D", regionStateId: "urgent-region", nameEn: "Test", nameMy: "စမ်းသပ်" } });
    await prisma.township.create({ data: { id: "urgent-township", code: "URG-T", districtId: "urgent-district", nameEn: "Hlaing", nameMy: "လှိုင်", deliveryFee: 0 } });
    await prisma.batch.create({ data: { id: batchId, shopId: "urgent-shop", hubId: "urgent-hub", label: "Test", pickupDate: new Date("2026-08-16T00:00:00Z") } });
  });
  afterAll(async () => { await prisma.$disconnect(); });

  // Optional local-only golden comparison. Supply an existing private fixture path
  // through the environment; no customer records are included in this repository.
  const localSamples = process.env.LOTAYA_MANIFEST_SAMPLE_DIR;
  const localExpectations = process.env.LOTAYA_MANIFEST_LOCAL_EXPECTATIONS;
  (localSamples && localExpectations ? test : test.skip).each([[" (3)", "16"], ["", "12"]])(
    "compares local manifest rows against private expectations %s",
    async (suffix, key) => {
      const golden = JSON.parse(readFileSync(localExpectations!, "utf8")) as Record<string, Array<{
        reference: string; customerName: string; phone: string; amount: number;
      }>>;
      const expected = golden[key]!;
      const pdf = readFileSync(join(localSamples!, `ရွှေနန်းမဒီ_—_အထည်ဆိုင်${suffix}.pdf`));
      const preview = await previewManifestPdf(batchId, pdf, actor);
      expect(preview.rows.map(row => [row.reference, row.customerName, row.customerPhone, row.codAmount]))
        .toEqual(expected.map(row => [row.reference, row.customerName,
          row.reference === "157" ? row.phone.split("/")[0]!.trim().replace(/^O/, "0") : row.phone, row.amount]));
    }, 30000);
  test("persists exact synthetic rows and rejects duplicate import", async () => {
    const pdf = await syntheticManifest(43);
    const preview = await previewManifestPdf(batchId, pdf, actor);
    const expected = syntheticRows(43);
    expect(preview.rows.map(row => [row.orderId, row.customerName, row.customerPhone, row.codAmount]))
      .toEqual(expected.map(row => [row.reference, row.customerName, row.phone, row.amount]));
    const parcels = preview.rows.map(row => ({
      orderId: row.orderId, customerName: row.customerName, customerPhone: row.customerPhone,
      address: row.address, codAmount: row.codAmount!, townshipId: "urgent-township", manifestImported: true,
      manifestSource: { ...row.evidence, fingerprint: preview.fingerprint, amountInterpretation: "COD",
        reviewedFields: ["identity", "customerName", "phone", "address", "codAmount"] },
    }));
    const saved = await bulkCreateParcels(batchId, { parcels }, actor);
    expect(saved.map(row => [row.orderId, row.customerName, row.customerPhone, row.codAmount]).sort())
      .toEqual(expected.map(row => [row.reference, row.customerName, row.phone, row.amount]).sort());
    await expect(bulkCreateParcels(batchId, { parcels }, actor)).rejects.toMatchObject({ code: "MANIFEST_DUPLICATE" });
    expect(await prisma.parcelFieldAudit.count({ where: { parcel: { batchId } } })).toBe(43);
  }, 30000);
  if (process.env.LOTAYA_MANIFEST_HTTP_TEST === "1") {
    test.each([21, 43])("partially confirms %i synthetic rows atomically over HTTP", async (count) => {
      const { app } = await import("../src/app.js");
      const { signAccessToken } = await import("../src/utils/jwt.js");
      const { createServer } = await import("node:http");
      const { once } = await import("node:events");
      const id = `urgent-http-batch-${count}`;
      await prisma.batch.create({ data: { id, shopId: "urgent-shop", hubId: "urgent-hub", label: id, pickupDate: new Date(count === 21 ? "2026-08-17T00:00:00Z" : "2026-08-18T00:00:00Z") } });
      const token = signAccessToken({ sub: actor.id, email: "urgent@example.invalid", role: actor.role, tokenVersion: 0 });
      const server = createServer(app);
      server.listen(0, "127.0.0.1"); await once(server, "listening");
      try {
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("Missing local test address");
        const base = `http://127.0.0.1:${address.port}/api/v1/operations/batches/${id}/manifest-drafts`;
        const auth = { Authorization: `Bearer ${token}` };
        const json = (body: unknown, method = "POST") => ({ method, headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const financial = async () => Promise.all([prisma.journalEntry.count(), prisma.riderReceivableRecognition.count(), prisma.osBatchObligation.count()]);
        const before = await financial();
        const pdf = await syntheticManifest(count, true);
        const response = await fetch(base, { method: "POST", headers: { ...auth, "Content-Type": "application/pdf" }, body: new Uint8Array(pdf) });
        expect(response.status).toBe(201);
        type Doc = { id: string; rows: Array<{ id: string; status: string; orderId: string }> };
        let doc = (await response.json() as { data: Doc }).data;
        expect(doc.rows).toHaveLength(count);
        expect(await prisma.parcel.count({ where: { batchId: id } })).toBe(0);
        expect(await financial()).toEqual(before);
        const decision = await fetch(`${base}/${doc.id}/amount-kind`, json({ kind: "COD" }));
        expect(decision.status).toBe(200);
        doc = (await decision.json() as { data: Doc }).data;
        const ready = doc.rows.filter(row => row.status === "READY");
        const flagged = doc.rows.find(row => row.status === "NEEDS_REVIEW");
        expect(ready).toHaveLength(count - 1);
        expect(flagged?.orderId).toBe(String(count));
        const confirm = () => fetch(`${base}/${doc.id}/confirm`, json({}));
        await prisma.$executeRawUnsafe(`CREATE TRIGGER test_manifest_failure BEFORE UPDATE OF documentJson ON ParcelManifestDraft WHEN NEW.id = '${doc.id}' BEGIN SELECT RAISE(ABORT, 'test draft failure'); END`);
        try {
          expect((await confirm()).status).toBe(500);
          expect(await prisma.parcel.count({ where: { batchId: id } })).toBe(0);
          const stored = await prisma.parcelManifestDraft.findUniqueOrThrow({ where: { id: doc.id } });
          expect((JSON.parse(stored.documentJson) as Doc).rows.filter(row => row.status === "READY")).toHaveLength(count - 1);
        } finally {
          await prisma.$executeRawUnsafe("DROP TRIGGER test_manifest_failure");
        }
        const attempts = await Promise.all([confirm(), confirm()]);
        expect(attempts.every(r => [200, 409].includes(r.status))).toBe(true);
        expect(attempts.some(r => r.status === 200)).toBe(true);
        expect(await prisma.parcel.count({ where: { batchId: id } })).toBe(count - 1);
        const correction = await fetch(`${base}/${doc.id}/rows/${flagged!.id}`, json({
          values: { customerPhone: syntheticRows(count)[count - 1]!.phone }, reviewedFields: ["phone"],
        }, "PATCH"));
        expect(correction.status).toBe(200);
        expect((await confirm()).status).toBe(200);
        const saved = await prisma.parcel.findMany({ where: { batchId: id } });
        expect(saved.map(row => [row.orderId, row.customerName, row.customerPhone, row.codAmount]).sort())
          .toEqual(syntheticRows(count).map(row => [row.reference, row.customerName, row.phone, row.amount]).sort());
        expect(await financial()).toEqual(before);
      } finally {
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      }
    }, 30000);
  }
});

const sampleDir = process.env.LOTAYA_MANIFEST_SAMPLE_DIR;
(sampleDir ? test : test.skip).each([[" (3)", 43, 2538400], ["", 21, 766000]])(
  "checks local source sample counts and amounts %s", async (suffix, count, total) => {
    const pdf = readFileSync(join(sampleDir!, `ရွှေနန်းမဒီ_—_အထည်ဆိုင်${suffix}.pdf`));
    const rows = parseStructuredManifest((await extractPdfTextItems(pdf)).items);
    expect(rows).toHaveLength(count);
    expect(new Set(rows.map(row => row.reference)).size).toBe(count);
    expect(rows.reduce((sum, row) => sum + (row.codAmount ?? 0), 0)).toBe(total);
  }, 30000);

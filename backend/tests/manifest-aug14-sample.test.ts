import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractPdfTextItems } from "../src/utils/pdf-text.js";
import { parseStructuredManifest } from "../src/utils/manifest-structured-parser.js";
import { syntheticManifest, syntheticRows } from "./helpers/synthetic-manifest.js";

test("extracts every synthetic row with its own identity, phone and COD", async () => {
  const pdf = await syntheticManifest(18);
  const extracted = await extractPdfTextItems(pdf);
  const rows = parseStructuredManifest(extracted.items);
  expect(rows.map(row => [row.orderId, row.customerName, row.phone, row.codAmount]))
    .toEqual(syntheticRows(18).map(row => [row.reference, row.customerName, row.phone, row.amount]));
  rows.forEach(row => expect(row.address).toContain("လှိုင်မြို့နယ်"));
});

const sampleDir = process.env.LOTAYA_MANIFEST_SAMPLE_DIR;
(sampleDir ? test : test.skip)("checks local August 14 sample structure without embedded customer data", async () => {
  const pdf = readFileSync(join(sampleDir!, "ရွှေနန်းမဒီ_—_အထည်ဆိုင် (1).pdf"));
  const extracted = await extractPdfTextItems(pdf);
  const rows = parseStructuredManifest(extracted.items);
  expect(extracted.pageCount).toBe(3);
  expect(rows).toHaveLength(18);
  expect(rows.reduce((sum, row) => sum + (row.codAmount ?? 0), 0)).toBe(862050);
  expect(rows.every(row => row.orderId && row.customerName && row.phone && row.address)).toBe(true);
}, 30000);

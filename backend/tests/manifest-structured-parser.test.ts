import { extractManifestPhones, parseStructuredManifest } from "../src/utils/manifest-structured-parser.js";
import type { PdfTextItem } from "../src/utils/manifest-text-parser.js";
import { manifestIdentityFromAudit, validatedManifestSource } from "../src/utils/manifest-source.js";

const item = (str: string, x: number, y: number, page = 1): PdfTextItem => ({ str, x, y, page });
const header = [
  item("No.", 60, 760), item("OS Order ID", 95, 760), item("Customer", 160, 760),
  item("Address", 260, 760), item("Phone", 420, 760), item("Delivery fee", 475, 760), item("COD", 560, 760),
];

test("maps No. to OS order ID only for the confirmed issuer and layout", () => {
  const layout = [
    item("No.", 60, 760), item("Customer", 100, 760), item("Address", 260, 760),
    item("Phone", 420, 760), item("Amount", 560, 760),
    item("008", 65, 700), item("Ma Su", 100, 700), item("House 12", 260, 700), item("25,000", 550, 700),
    item("12", 65, 640), item("Daw Mya", 100, 640), item("House 14", 260, 640), item("30,000", 550, 640),
  ];
  const title = [item("ရွှေနန်းမဒီ", 50, 810), item("— Delivery Manifest", 130, 810)];
  const confirmed = parseStructuredManifest([...title, ...layout]);
  expect(confirmed.map((row) => [row.orderId, row.evidence.fieldConfidence.identity, row.evidence.sourceRowIndex, row.evidence.sourcePage]))
    .toEqual([["008", "high", 1, 1], ["12", "high", 2, 1]]);
  for (const other of [layout, [item("Other shop", 50, 810), title[1]!, ...layout],
    [...title, ...layout.map((entry) => entry.str === "Amount" ? { ...entry, str: "COD" } : entry)]]) {
    expect(parseStructuredManifest(other).map((row) => [row.orderId, row.evidence.fieldConfidence.identity]))
      .toEqual([["", "review"], ["", "review"]]);
  }
});

test("extracts multiple Myanmar and Western phones without treating address numbers as phones", () => {
  const result = extractManifestPhones("No. 12/4 လမ်း ၀၉ ၀၀၀ ၀၀၀၀၀၂ / 09-000000001, 80/86");
  expect(result.phones).toEqual(["09000000002", "09000000001"]);
  expect(result.rest).toContain("12/4");
  expect(result.rest).toContain("80/86");
  expect(extractManifestPhones("O9.957559499").ambiguous).toBe(true);
  expect(extractManifestPhones("O9.957559499").phones).toEqual([]);
});

test("preserves original address punctuation and spacing outside extracted phone spans", () => {
  const address = "  အမှတ်  ၁၂၊  လမ်း  (အရှေ့)၊  ";
  expect(extractManifestPhones(address).rest).toBe(address);
  expect(extractManifestPhones("အမှတ်  ၁၂၊  လမ်း  (အရှေ့)  09000000002").rest)
    .toBe("အမှတ်  ၁၂၊  လမ်း  (အရှေ့)");
  expect(extractManifestPhones("12/4,  Main Road  Phone: 09000000002").rest)
    .toBe("12/4,  Main Road");
});

test("uses the COD column and explicit order identity, ignoring delivery fees and address digits", () => {
  const rows = parseStructuredManifest([...header,
    item("1", 65, 700), item("OS-11", 95, 700), item("Ma Su", 160, 700),
    item("12 Insein Road", 260, 714), item("09 000 000002", 420, 700),
    item("4,000", 480, 700), item("25,000 MMK", 550, 700),
    item("2", 65, 640), item("OS-12", 95, 640), item("Daw Mya", 160, 640),
    item("House 99", 260, 640), item("4,500", 480, 640), item("30,000 MMK", 550, 640),
  ]);
  expect(rows.map(({ orderId, customerName, address, phone, codAmount }) => ({ orderId, customerName, address, phone, codAmount }))).toEqual([
    { orderId: "OS-11", customerName: "Ma Su", address: "12 Insein Road", phone: "09000000002", codAmount: 25000 },
    { orderId: "OS-12", customerName: "Daw Mya", address: "House 99", phone: "", codAmount: 30000 },
  ]);
  expect(rows[0]!.evidence.amountKind).toBe("COD");
});

test("does not substitute a delivery fee for a missing COD or guess an unknown layout", () => {
  const rows = parseStructuredManifest([...header, item("1", 65, 700), item("Ma Su", 160, 700),
    item("House 14", 260, 700), item("4,000", 480, 700)]);
  expect(rows[0]!.codAmount).toBeNull();
  expect(rows[0]!.evidence.fieldConfidence.codAmount).toBe("missing");
  expect(parseStructuredManifest([item("1", 65, 700), item("25,000", 550, 700)])).toEqual([]);
});

test("keeps cross-page fragments with one row and flags them for review", () => {
  const rows = parseStructuredManifest([...header,
    item("1", 65, 700), item("Ma Su", 160, 700), item("First address", 260, 700), item("25,000", 550, 700),
    item("09 000 000002", 260, 90),
    item("2", 65, 790, 2), item("Daw Mya", 160, 790, 2), item("Second address", 260, 790, 2), item("30,000", 550, 790, 2),
  ]);
  expect(rows[0]!.phone).toBe("");
  expect(rows[1]!.phone).toBe("09000000002");
  expect(rows[1]!.evidence.sourcePages).toEqual([1, 2]);
  expect(rows[1]!.evidence.fieldConfidence.phone).toBe("review");
});

test("accepts reliable Myanmar fields and flags only the affected field", () => {
  const rows = parseStructuredManifest([...header,
    item("1", 65, 700), item("OS-1", 95, 700), item("မမ", 160, 700),
    item("လှိုင်မြို့နယ် 09 000 000002", 260, 700), item("25,000", 550, 700),
    item("2", 65, 640), item("OS-2", 95, 640), item("မမ", 160, 640),
    item("အင်းစိန်မြို့နယ်", 260, 640), item("O9.957559499", 420, 640), item("30,000", 550, 640),
  ]);
  expect(rows[0]!.evidence.fieldConfidence).toEqual({ identity: "high", customerName: "high", address: "high", phone: "high", codAmount: "high" });
  expect(rows[1]!.evidence.fieldConfidence).toEqual({ identity: "high", customerName: "high", address: "high", phone: "review", codAmount: "high" });
});

test("retains ambiguous duplicate source rows without assigning neighboring values", () => {
  const rows = parseStructuredManifest([...header,
    item("1", 65, 700), item("First", 160, 700), item("House 1", 260, 700), item("25,000", 550, 700),
    item("1", 65, 640), item("Second", 160, 640), item("House 2", 260, 640), item("30,000", 550, 640),
  ]);
  expect(rows).toHaveLength(2);
  expect(rows.map(row => [row.orderId, row.codAmount, row.evidence.fieldConfidence.identity]))
    .toEqual([["", null, "review"], ["", null, "review"]]);
  expect(rows[0]!.evidence.sourceText).toContain("First");
  expect(rows[1]!.evidence.sourceText).toContain("Second");
});

test("requires explicit review for uncertain fields and ignores unrelated audit records", () => {
  const source = { reference: "1", fingerprint: "a".repeat(64), sourcePages: [1], sourceText: "source", rawText: "raw",
    amountKind: "UNSPECIFIED", amountInterpretation: "COD", fieldConfidence: {
      identity: "review", customerName: "high", phone: "missing", address: "review", codAmount: "review",
    }, reviewedFields: ["identity", "phone", "address", "codAmount"] };
  expect(validatedManifestSource(source)).toMatchObject({ reference: "1" });
  expect(() => validatedManifestSource({ ...source, reviewedFields: ["identity"] })).toThrow();
  expect(manifestIdentityFromAudit(JSON.stringify({ manifestSource: source }))).toBe(JSON.stringify(["a".repeat(64), "1"]));
  expect(manifestIdentityFromAudit("not JSON")).toBeNull();
});

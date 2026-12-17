import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

export const syntheticRows = (count: number) => {
  const fixture = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/manifest-sample-row-checks.json"), "utf8")) as Record<string, Array<{reference: string; customerName: string; phone: string; amount: number}>>;
  if (count === 21 || count === 43) return fixture[count === 21 ? "12" : "16"]!;
  return Array.from({ length: count }, (_, index) => ({
  reference: String(index + 1),
  customerName: `Test Customer ${index + 1}`,
  phone: `0911111${String(index + 1).padStart(4, "0")}`,
  amount: 10000 + index * 1000,
}));
};

export async function syntheticManifest(count: number, ambiguousLast = false) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(readFileSync(join(process.cwd(), "assets/fonts/NotoSansMyanmar-Regular.ttf")), { subset: true });
  const latin = await pdf.embedFont(StandardFonts.Helvetica);
  const rows = syntheticRows(count);
  const height = 820 + count * 48;
  const page = pdf.addPage([650, height]);
  const draw = (text: string, x: number, y: number) => page.drawText(text, { x, y, size: 10, font: /[^\x00-\x7F]/.test(text) ? font : latin });
  draw("ရွှေနန်းမဒီ", 50, height - 30);
  draw("Delivery Manifest", 180, height - 30);
  for (const [text, x] of [["No.", 60], ["Customer", 100], ["Address", 260], ["Phone", 420], ["Amount", 550]] as const) draw(text, x, height - 60);
  rows.forEach((row, index) => {
    const y = height - 100 - index * 48;
    draw(row.reference, 65, y); draw(row.customerName, 100, y);
    draw("လှိုင်မြို့နယ်", 260, y);
    draw(ambiguousLast && index === count - 1 ? "O9.000000001" : row.phone, 420, y); draw(row.amount.toLocaleString("en-US"), 550, y);
  });
  return Buffer.from(await pdf.save());
}

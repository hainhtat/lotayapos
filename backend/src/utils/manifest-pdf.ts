import { readFileSync } from "node:fs";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import type { Font as FontkitFont } from "@pdf-lib/fontkit";
import { PDFDocument, PDFFont, RGB, StandardFonts, rgb } from "pdf-lib";
import { groupManifestParcels, manifestFeeTotal, riderManifestMoney, type LinkedManifestParcel } from "./manifest-presentation.js";

export type ManifestParcel = LinkedManifestParcel & {
  id?: string;
  trackingNumber: string;
  orderId?: string | null;
  customerName: string;
  customerPhone: string | null;
  address: string;
  codAmount: number;
  actualCodCollected?: number | null;
  deliveryFee?: number | null;
  paidToOsFeeIncluded?: boolean;
  collectionMode?: string;
  commissionAmount?: number;
  /** Final rider-payable total for the whole linked group, shown only on its first row. */
  linkGroupTotal?: number | null;
  zone: string | null;
  township: string | null;
  batchLabel?: string;
  shopName?: string;
  /** Parcel status enum (e.g. ASSIGNED) — rendered as a short Status label */
  status?: string;
  /** Return/exception reason and note, never a status code */
  note?: string | null;
  dateChange?: { nextDeliveryDate: string; reason: string } | null;
};

export type ManifestSection = {
  riderName: string;
  hubName?: string;
  parcels: ManifestParcel[];
};

export type ManifestInput = {
  sections?: ManifestSection[];
  /** @deprecated Prefer sections for multi-rider manifests */
  riderName?: string;
  /** @deprecated Prefer sections for multi-rider manifests */
  batchLabels?: string[];
  /** @deprecated Prefer sections for multi-rider manifests */
  parcels?: ManifestParcel[];
  generatedAt?: Date;
  statusesLabel?: string;
  documentTitle?: string;
  noteLabel?: string;
  documentSubtitle?: string;
  footerLabel?: string;
};

function isOsHandoverDocument(title?: string) {
  return title === "Return to OS Handover" || title === "Paid to OS Handover" || title === "OS Handover Report";
}

function handoverBrandLabel(title?: string) {
  if (title === "Return to OS Handover") return "Return Handover";
  if (title === "Paid to OS Handover") return "Paid to OS Handover";
  if (title === "OS Handover Report") return "OS Handover Report";
  return "Active Rider Sheet";
}

/** Active rider sheets retain A4 portrait; OS handovers use A4 landscape. */
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const RETURN_PAGE_WIDTH = 841.89;
const RETURN_PAGE_HEIGHT = 595.28;
const MARGIN_X = 18;
const MARGIN_BOTTOM = 28;

const BRAND = {
  blue: rgb(0.082, 0.596, 0.937),
  accent: rgb(0.027, 0.529, 0.875),
  navy: rgb(0.063, 0.075, 0.094),
  slate: rgb(0.2, 0.255, 0.333),
  soft: rgb(0.918, 0.965, 1),
  softGray: rgb(0.945, 0.961, 0.976),
  line: rgb(0.796, 0.835, 0.882),
  zebra: rgb(0.973, 0.98, 0.988),
  white: rgb(1, 1, 1),
  muted: rgb(0.392, 0.455, 0.545),
  green: rgb(0.071, 0.651, 0.416),
  warning: rgb(0.71, 0.345, 0.035),
  linkedTint: rgb(0.955, 0.979, 1),
  linkedLine: rgb(0.41, 0.73, 0.96),
};

/** Landscape widths give return handovers space to wrap customer/address/reason. */
const RETURN_COL_DEFS = [
  ["#", 18], ["Order", 50], ["Batch", 56], ["Merchant", 62], ["Customer", 80],
  ["Phone", 56], ["Township", 65], ["Address", 128], ["COD", 47], ["Fee", 42],
  ["Total", 48], ["Status", 44], ["Note", 105],
] as const;
const PORTRAIT_COL_DEFS = [
  ["#", 14], ["Order", 38], ["Batch", 42], ["Merchant", 42], ["Customer", 55],
  ["Phone", 45], ["Township", 48], ["Address", 70], ["COD", 35], ["Fee", 30],
  ["Total", 34], ["Status", 38], ["Note", 48],
] as const;

function columns(defs: ReadonlyArray<readonly [string, number]>) {
  return defs.reduce<Array<{key:string;x:number;w:number}>>((cols,[key,w])=>{
    const x=cols.length?cols[cols.length-1]!.x+cols[cols.length-1]!.w:MARGIN_X;
    cols.push({key,x,w});
    return cols;
  },[]);
}
const RETURN_COLS = columns(RETURN_COL_DEFS);
const PORTRAIT_COLS = columns(PORTRAIT_COL_DEFS);

const MYANMAR_RE = /[\u1000-\u109F\uA9E0-\uA9FF\uAA60-\uAA7F]/;

const STATUS_SHORT: Record<string, string> = {
  CREATED: "CRT",
  PICKED_UP: "PKU",
  ASSIGNED: "ASN",
  OUT_FOR_DELIVERY: "OFD",
  DELIVERED: "DLV",
  PARTIAL: "PRT",
  FAILED: "FLD",
  REJECTED: "REJ",
  PENDING_RETURN: "PRN",
  RETURNED: "RTN",
};

function fallbackGraphemes(value: string) {
  const parts: string[] = [];
  for (const char of value) {
    const prior = parts.at(-1);
    if ((/\p{Mark}/u.test(char) || prior?.endsWith("\u200D")) && parts.length) parts[parts.length - 1] += char;
    else if (/[\u200C\u200D]/.test(char) && parts.length) parts[parts.length - 1] += char;
    else if (/\p{Regional_Indicator}/u.test(char) && prior && /^\p{Regional_Indicator}$/u.test(prior)) parts[parts.length - 1] += char;
    else parts.push(char);
  }
  return parts;
}

function graphemes(value: string) {
  if (typeof Intl.Segmenter === "function") {
    return [...new Intl.Segmenter("my", { granularity: "grapheme" }).segment(value)].map((part) => part.segment);
  }
  return fallbackGraphemes(value);
}

export function fitManifestText(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return "-";
  const parts = graphemes(normalized);
  return parts.length > maxLength ? `${parts.slice(0, Math.max(1, maxLength - 3)).join("")}...` : normalized;
}

function wrapManifestText(value: string, maxChars: number, maxLines = 4) {
  const normalized=value.replace(/\s+/g," ").trim();
  if(!normalized)return ["-"];
  const words=normalized.split(" ");
  const lines:string[]=[];
  let line="";
  for(const word of words){
    const parts=graphemes(word);
    while(parts.length>maxChars){
      const head=parts.splice(0,maxChars).join("");
      if(line){lines.push(line);line="";}
      lines.push(head);
    }
    const remaining=parts.join("");
    if(line&&graphemes(`${line} ${remaining}`).length>maxChars){lines.push(line);line=remaining;}
    else line=line?`${line} ${remaining}`:remaining;
  }
  if(line)lines.push(line);
  if(lines.length>maxLines){lines.length=maxLines;lines[maxLines-1]=fitManifestText(lines[maxLines-1]!,Math.max(1,maxChars-3));}
  return lines;
}

function money(value: number) {
  return `${Math.round(value).toLocaleString("en-US")} ks`;
}

function statusLabel(status?: string) {
  if (!status) return "-";
  return STATUS_SHORT[status] ?? status.slice(0, 3).toUpperCase();
}

function totalsFor(parcels: ManifestParcel[], returnHandover = false) {
  const totalCod = parcels.reduce((sum, parcel) => sum + parcel.codAmount, 0);
  const totalFees = returnHandover
    ? parcels.reduce((sum, parcel) => sum + (parcel.paidToOsFeeIncluded ? parcel.deliveryFee ?? 0 : 0), 0)
    : manifestFeeTotal(parcels);
  if (returnHandover) return { totalCod, totalFees, totalAmount: totalCod + totalFees, count: parcels.length, paidToOs: 0, commission: 0, riderPayable: totalCod + totalFees };
  const riderMoney = riderManifestMoney(parcels);
  return { totalCod: riderMoney.riderCod, totalFees: riderMoney.riderFees, totalAmount: riderMoney.riderCod + riderMoney.riderFees, count: parcels.length, ...riderMoney };
}

function normalizeSections(input: ManifestInput): ManifestSection[] {
  if (input.sections?.length) return input.sections;
  return [{ riderName: input.riderName ?? "Unassigned", parcels: input.parcels ?? [] }];
}

function formatYangonStamp(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Yangon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")} (Yangon)`;
}

function loadMyanmarFontBytes() {
  if (!loadMyanmarFontBytes.cache) {
    loadMyanmarFontBytes.cache = readFileSync(join(process.cwd(), "assets/fonts/NotoSansMyanmar-Regular.ttf"));
  }
  return loadMyanmarFontBytes.cache;
}
loadMyanmarFontBytes.cache = null as Buffer | null;

type FontPair = { regular: PDFFont; bold: PDFFont; myanmar: PDFFont; myanmarKit: FontkitFont };

/**
 * pdf-lib drawSvgPath applies scale(s, -s) assuming SVG y-down.
 * Fontkit paths are font y-up — negate Y so glyphs sit upright on the baseline.
 */
function flipFontkitSvgPathY(path: string): string {
  return path.replace(/([MLQC])([^MLQCZ]+)/gi, (_full, cmd: string, args: string) => {
    const nums = args
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const step = cmd.toUpperCase() === "C" ? 6 : cmd.toUpperCase() === "Q" ? 4 : 2;
    const out: number[] = [];
    for (let i = 0; i < nums.length; i += step) {
      for (let j = 0; j < step; j += 1) {
        const n = nums[i + j] ?? 0;
        out.push(j % 2 === 1 ? -n : n);
      }
    }
    return `${cmd}${out.join(" ")}`;
  });
}

function drawShapedMyanmar(
  page: ReturnType<PDFDocument["addPage"]>,
  font: FontkitFont,
  text: string,
  x: number,
  y: number,
  size: number,
  color: RGB,
  glyphPathCache: Map<number, string>,
) {
  const run = font.layout(text);
  const scale = size / font.unitsPerEm;
  let cursorX = x;
  let cursorY = y;
  for (let i = 0; i < run.glyphs.length; i += 1) {
    const glyph = run.glyphs[i]!;
    const pos = run.positions[i]!;
    let flipped = glyphPathCache.get(glyph.id);
    if (flipped === undefined) {
      const raw = glyph.path?.toSVG?.() ?? "";
      flipped = raw ? flipFontkitSvgPathY(raw) : "";
      glyphPathCache.set(glyph.id, flipped);
    }
    if (flipped) {
      page.drawSvgPath(flipped, {
        x: cursorX + pos.xOffset * scale,
        y: cursorY + pos.yOffset * scale,
        scale,
        color,
      });
    }
    cursorX += pos.xAdvance * scale;
    cursorY += pos.yAdvance * scale;
  }
  return cursorX - x;
}

function isMyanmarCharacter(char: string) {
  return /[\u1000-\u109F\uA9E0-\uA9FF\uAA60-\uAA7F]/.test(char);
}

function scriptRuns(text: string) {
  const runs: Array<{ text: string; myanmar: boolean }> = [];
  const chars = [...text];
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]!;
    const myanmar = isMyanmarCharacter(char)
      || (/^[\u200C\u200D]$/.test(char) && (runs.at(-1)?.myanmar === true || isMyanmarCharacter(chars[index + 1] ?? "")));
    const prior = runs.at(-1);
    if (prior?.myanmar === myanmar) prior.text += char;
    else runs.push({ text: char, myanmar });
  }
  return runs;
}

/** Standard Helvetica uses WinAnsi; parcel text can contain emoji or other glyphs it cannot encode. */
function printableLatinText(text: string, font: PDFFont) {
  const replacements: Record<string, string> = {
    "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2212": "-",
    "\u2018": "'", "\u2019": "'", "\u201C": '"', "\u201D": '"', "\u2026": "...",
    "\u00A0": " ",
  };
  return graphemes(text).map((part) => {
    const replacement = [...part].map((char) => replacements[char] ?? char).join("");
    try {
      font.encodeText(replacement);
      return replacement;
    } catch {
      return "?";
    }
  }).join("");
}

type PageContext = {
  doc: PDFDocument;
  page: ReturnType<PDFDocument["addPage"]>;
  fonts: FontPair;
  y: number;
  pageIndex: number;
  continued: boolean;
  glyphPathCache: Map<number, string>;
  pageWidth: number;
  pageHeight: number;
  cols: Array<{key:string;x:number;w:number}>;
  tableRight: number;
  marginBottom: number;
  returnHandover: boolean;
};

function drawRect(ctx: PageContext, x: number, y: number, w: number, h: number, fill: RGB, stroke?: RGB) {
  ctx.page.drawRectangle({ x, y, width: w, height: h, color: fill, borderColor: stroke, borderWidth: stroke ? 0.5 : 0 });
}

function drawText(
  ctx: PageContext,
  text: string,
  x: number,
  y: number,
  size: number,
  bold = false,
  color = BRAND.navy,
) {
  if (!text) return;
  if (MYANMAR_RE.test(text)) {
    let cursorX = x;
    for (const run of scriptRuns(text)) {
      if (run.myanmar) {
        const width = drawShapedMyanmar(ctx.page, ctx.fonts.myanmarKit, run.text, cursorX, y, size, color, ctx.glyphPathCache);
        ctx.page.drawText(run.text, { x: cursorX, y, size, font: ctx.fonts.myanmar, opacity: 0 });
        cursorX += width;
      } else {
        const font = bold ? ctx.fonts.bold : ctx.fonts.regular;
        const printable = printableLatinText(run.text, font);
        ctx.page.drawText(printable, { x: cursorX, y, size, font, color });
        cursorX += font.widthOfTextAtSize(printable, size);
      }
    }
    return;
  }
  ctx.page.drawText(printableLatinText(text, bold ? ctx.fonts.bold : ctx.fonts.regular), {
    x,
    y,
    size,
    font: bold ? ctx.fonts.bold : ctx.fonts.regular,
    color,
  });
}

function drawFooter(ctx: PageContext, footerLabel = "Lotaya Delivery - Active rider sheet") {
  drawText(ctx, footerLabel, MARGIN_X, 12, 7, false, BRAND.muted);
  drawText(ctx, `Page ${ctx.pageIndex + 1}`, ctx.pageWidth - 48, 12, 7, false, BRAND.muted);
}

function drawBrandBar(ctx: PageContext, label = "Active Rider Sheet") {
  drawRect(ctx, 0, ctx.pageHeight - 22, ctx.pageWidth, 22, BRAND.blue);
  drawText(ctx, "LOTAYA", MARGIN_X, ctx.pageHeight - 15, 10, true, BRAND.white);
  drawText(ctx, label, MARGIN_X + 58, ctx.pageHeight - 14, 8, false, BRAND.white);
}

function drawRiderSheetHeader(
  ctx: PageContext,
  section: ManifestSection,
  totals: ReturnType<typeof totalsFor>,
  generatedAt: Date,
  statusesLabel: string,
  selectedRidersLabel: string,
  documentTitle = "All Active Deliveries",
  documentSubtitle = "All remaining assigned orders combined",
) {
  drawBrandBar(ctx, handoverBrandLabel(documentTitle));
  ctx.y = ctx.pageHeight - 40;
  const riderTitle = documentTitle === "All Active Deliveries";
  const title = ctx.continued
    ? `${documentTitle} - ${riderTitle ? "Rider: " : ""}${fitManifestText(section.riderName, 42)} (continued)`
    : `${documentTitle} - ${riderTitle ? "Rider: " : ""}${fitManifestText(section.riderName, 48)}`;
  drawText(ctx, title, MARGIN_X, ctx.y, 12, true, BRAND.navy);
  ctx.y -= 14;
  drawText(ctx, `Generated: ${formatYangonStamp(generatedAt)}  |  ${documentSubtitle}`, MARGIN_X, ctx.y, 7, false, BRAND.muted);
  ctx.y -= 11;
  drawText(ctx, `Selected statuses: ${statusesLabel}`, MARGIN_X, ctx.y, 7, false, BRAND.slate);
  ctx.y -= 11;
  if (!isOsHandoverDocument(documentTitle)) {
    drawText(ctx, "Blue L / bracket: linked parcels (shared fee once). Amber clock: next delivery date in Note.", MARGIN_X, ctx.y, 7, false, BRAND.muted);
    ctx.y -= 11;
  }
  drawText(ctx, `${isOsHandoverDocument(documentTitle) ? "Handover" : "Selected riders"}: ${fitManifestText(selectedRidersLabel, 90)}`, MARGIN_X, ctx.y, 7, false, BRAND.slate);
  if (section.hubName) {
    ctx.y -= 11;
    drawText(ctx, `Hub: ${fitManifestText(section.hubName, 40)}`, MARGIN_X, ctx.y, 7, false, BRAND.muted);
  }
  ctx.y -= 16;

  const cards = isOsHandoverDocument(documentTitle)
    ? [
        { label: "Orders", value: String(totals.count), color: BRAND.blue },
        { label: "COD", value: money(totals.totalCod), color: BRAND.navy },
        { label: "Fees", value: money(totals.totalFees), color: BRAND.green },
        { label: "Total", value: money(totals.totalAmount), color: BRAND.accent },
      ]
    : [
        { label: "Orders", value: String(totals.count), color: BRAND.blue },
        { label: "Rider COD", value: money(totals.totalCod), color: BRAND.navy },
        { label: "Rider fees", value: money(totals.totalFees), color: BRAND.green },
        { label: "Paid to OS", value: `-${money(totals.paidToOs)}`, color: BRAND.warning },
        { label: "Commission", value: `-${money(totals.commission)}`, color: BRAND.warning },
        { label: "Rider payable", value: money(totals.riderPayable), color: BRAND.accent },
      ];
  const cardW = (ctx.pageWidth - MARGIN_X * 2 - (cards.length - 1) * 4) / cards.length;
  cards.forEach((card, index) => {
    const x = MARGIN_X + index * (cardW + 4);
    drawRect(ctx, x, ctx.y - 34, cardW, 38, BRAND.soft, BRAND.line);
    drawRect(ctx, x, ctx.y - 34, 3, 38, card.color);
    drawText(ctx, card.label, x + 10, ctx.y - 10, 7, false, BRAND.muted);
    drawText(ctx, fitManifestText(card.value, cards.length > 4 ? 11 : 16), x + 8, ctx.y - 26, cards.length > 4 ? 7 : 9, true, BRAND.navy);
  });
  ctx.y -= 48;
}

function drawTableHeader(ctx: PageContext, noteLabel?: string, returnHandover = false) {
  const h = 18;
  drawRect(ctx, MARGIN_X, ctx.y - h, ctx.tableRight - MARGIN_X, h, BRAND.softGray, BRAND.line);
  ctx.cols.forEach((col) => {
    const label = col.key === "Note" && noteLabel
      ? noteLabel
      : !returnHandover && col.key === "COD"
        ? "Rider COD"
        : !returnHandover && col.key === "Fee"
          ? "Rider fee"
          : !returnHandover && col.key === "Total"
            ? "Rider payable"
            : col.key;
    drawText(ctx, label, col.x + 2, ctx.y - 12, 6, true, BRAND.slate);
  });
  ctx.y -= h + 2;
}

function startRiderPage(
  ctx: PageContext,
  section: ManifestSection,
  totals: ReturnType<typeof totalsFor>,
  generatedAt: Date,
  statusesLabel: string,
  selectedRidersLabel: string,
  documentTitle?: string,
  noteLabel?: string,
  documentSubtitle?: string,
) {
  drawRiderSheetHeader(ctx, section, totals, generatedAt, statusesLabel, selectedRidersLabel, documentTitle, documentSubtitle);
  drawTableHeader(ctx, noteLabel, isOsHandoverDocument(documentTitle));
}

function drawParcelRow(ctx: PageContext, parcel: ManifestParcel, index: number, returnHandover = false, firstLinked = false, lastLinked = false) {
  const groupComplete = !parcel.linkGroup?.parcelStatuses || parcel.linkGroup.parcelStatuses.every((status) => status === "DELIVERED");
  const fee = parcel.linkGroup && !returnHandover ? (firstLinked && groupComplete ? parcel.linkGroup.totalDeliveryFee : 0) : parcel.deliveryFee ?? 0;
  const includedFee = returnHandover && !parcel.paidToOsFeeIncluded ? 0 : fee;
  const paidToOs = !returnHandover && parcel.collectionMode === "PAID_BY_OS";
  const paidToOsAmount = paidToOs ? parcel.codAmount + (parcel.paidToOsFeeIncluded ? fee : 0) : 0;
  const parcelCod = parcel.status === "PARTIAL" ? parcel.actualCodCollected ?? 0 : parcel.codAmount;
  const riderGross = (paidToOs ? 0 : parcelCod) + (paidToOs && parcel.paidToOsFeeIncluded ? 0 : fee);
  const riderPayable = riderGross - (parcel.commissionAmount ?? 0);
  const total = returnHandover ? parcel.codAmount + includedFee : parcel.linkGroup ? (firstLinked ? parcel.linkGroupTotal ?? riderPayable : 0) : riderPayable;
  const orderLabel = parcel.orderId?.trim() || parcel.trackingNumber;
  const address = parcel.address.replace(/\s+/g, " ").trim();
  const shopLines=wrapManifestText(parcel.shopName??"-",ctx.returnHandover?18:10,3);
  const customerLines=wrapManifestText(parcel.customerName,ctx.returnHandover?22:11,4);
  const addressLines=wrapManifestText(address,ctx.returnHandover?38:14,4);
  const dateNote = parcel.dateChange && !returnHandover ? `Next ${parcel.dateChange.nextDeliveryDate} (${parcel.dateChange.reason.replace(/_/g, " ").toLowerCase()})` : "";
  const accountingNote = paidToOs ? `Paid to OS ${money(paidToOsAmount)}; commission -${money(parcel.commissionAmount ?? 0)}` : parcel.commissionAmount ? `Commission -${money(parcel.commissionAmount)}` : "";
  const linkedNote = parcel.linkGroup && !returnHandover && firstLinked ? `Linked group rider total ${money(parcel.linkGroupTotal ?? riderPayable)}` : "";
  const noteLines=wrapManifestText([dateNote, accountingNote, linkedNote, parcel.note?.trim()].filter(Boolean).join("; "),ctx.returnHandover?32:11,4);
  const rowLines=Math.max(shopLines.length,customerLines.length,addressLines.length,noteLines.length,parcel.orderId?.trim()?2:1);
  const rowH=Math.max(18,rowLines*8+6);
  if (ctx.y - rowH < ctx.marginBottom) return false;
  if (parcel.linkGroup && !returnHandover) drawRect(ctx, MARGIN_X, ctx.y - rowH, ctx.tableRight - MARGIN_X, rowH, BRAND.linkedTint);
  else if (index % 2 === 1) drawRect(ctx, MARGIN_X, ctx.y - rowH, ctx.tableRight - MARGIN_X, rowH, BRAND.zebra);
  ctx.page.drawRectangle({x:MARGIN_X,y:ctx.y-rowH,width:ctx.tableRight-MARGIN_X,height:rowH,borderColor:BRAND.line,borderWidth:0.4});
  if (parcel.linkGroup && !returnHandover) {
    const x = MARGIN_X + 1.5;
    ctx.page.drawLine({ start: { x, y: ctx.y - (firstLinked ? 3 : 0) }, end: { x, y: ctx.y - rowH + (lastLinked ? 3 : 0) }, thickness: 1.5, color: BRAND.linkedLine });
    if (firstLinked) ctx.page.drawLine({ start: { x, y: ctx.y - 3 }, end: { x: x + 4, y: ctx.y - 3 }, thickness: 1.5, color: BRAND.linkedLine });
    if (lastLinked) ctx.page.drawLine({ start: { x, y: ctx.y - rowH + 3 }, end: { x: x + 4, y: ctx.y - rowH + 3 }, thickness: 1.5, color: BRAND.linkedLine });
  }

  const y1 = ctx.y - 10;
  const cols=ctx.cols;
  const statusCol = cols[11]!;
  const noteCol = cols[12]!;

  drawText(ctx, String(index + 1), cols[0]!.x + 2, y1, 7, true, BRAND.slate);
  drawText(ctx, fitManifestText(orderLabel, parcel.linkGroup && !returnHandover ? 8 : 13), cols[1]!.x + 2, y1, 7, true,
    parcel.dateChange && !returnHandover && !parcel.orderId?.trim() ? BRAND.warning : parcel.linkGroup && !returnHandover ? BRAND.accent : BRAND.navy);
  if (parcel.linkGroup && !returnHandover) drawText(ctx, "L", cols[1]!.x + cols[1]!.w - 8, y1, 6, true, BRAND.accent);
  if (parcel.orderId?.trim()) {
    drawText(ctx, fitManifestText(parcel.trackingNumber, parcel.dateChange && !returnHandover ? 10 : 15), cols[1]!.x + 2, y1-8, 5.5, false, parcel.dateChange && !returnHandover ? BRAND.warning : BRAND.muted);
  }
  drawText(ctx, fitManifestText(parcel.batchLabel ?? "-", 16), cols[2]!.x + 2, y1, 6.5);
  shopLines.forEach((line,i)=>drawText(ctx,line,cols[3]!.x+2,y1-i*8,6.2));
  customerLines.forEach((line,i)=>drawText(ctx,line,cols[4]!.x+2,y1-i*8,6.2,true));
  drawText(ctx, fitManifestText(parcel.customerPhone ?? "-", 15), cols[5]!.x + 2, y1, 6, false, BRAND.slate);
  drawText(ctx, fitManifestText(parcel.township ?? parcel.zone ?? "-", 17), cols[6]!.x + 2, y1, 6, false, BRAND.slate);
  addressLines.forEach((line,i)=>drawText(ctx,line,cols[7]!.x+2,y1-i*8,6));
  drawText(ctx, money(returnHandover ? parcel.codAmount : paidToOs ? 0 : parcelCod), cols[8]!.x + 1, y1, 6, true);
  drawText(ctx, parcel.linkGroup && !returnHandover && !firstLinked ? "-" : money(returnHandover ? includedFee : paidToOs && parcel.paidToOsFeeIncluded ? 0 : fee), cols[9]!.x + 1, y1, 6, Boolean(parcel.linkGroup && !returnHandover), parcel.linkGroup && !returnHandover ? BRAND.accent : BRAND.slate);
  drawText(ctx, parcel.linkGroup && !returnHandover && !firstLinked ? "-" : money(total), cols[10]!.x + 1, y1, 6.5, true, total < 0 ? BRAND.warning : BRAND.accent);
  drawText(ctx, statusLabel(parcel.status), statusCol.x + 1, y1, 6, true, BRAND.slate);
  if (parcel.dateChange && !returnHandover) {
    const cx = statusCol.x + 23;
    const cy = y1 + 2;
    ctx.page.drawCircle({ x: cx, y: cy, size: 3, borderColor: BRAND.warning, borderWidth: 0.8 });
    ctx.page.drawLine({ start: { x: cx, y: cy }, end: { x: cx, y: cy + 2 }, thickness: 0.6, color: BRAND.warning });
    ctx.page.drawLine({ start: { x: cx, y: cy }, end: { x: cx + 1.5, y: cy - 1 }, thickness: 0.6, color: BRAND.warning });
  }
  noteLines.forEach((line,i)=>drawText(ctx,line,noteCol.x+1,y1-i*8,6,false,parcel.dateChange && !returnHandover ? BRAND.warning : BRAND.muted));

  ctx.y -= rowH;
  return true;
}

function drawSectionTotals(ctx: PageContext, totals: ReturnType<typeof totalsFor>, returnHandover = false) {
  drawRect(ctx, MARGIN_X, ctx.y - 24, ctx.tableRight - MARGIN_X, 22, BRAND.blue);
  drawText(
    ctx,
    returnHandover
      ? `Orders: ${totals.count}   COD: ${money(totals.totalCod)}   Fees: ${money(totals.totalFees)}   Total: ${money(totals.totalAmount)}`
      : `Orders: ${totals.count} | Rider COD: ${money(totals.totalCod)} | Fees: ${money(totals.totalFees)} | OS: -${money(totals.paidToOs)} | Commission: -${money(totals.commission)} | Payable: ${money(totals.riderPayable)}`,
    MARGIN_X + 8,
    ctx.y - 15,
    8,
    true,
    BRAND.white,
  );
  ctx.y -= 30;
}

async function buildPdfDocument(input: ManifestInput) {
  const generatedAt = input.generatedAt ?? new Date();
  const statusesLabel = input.statusesLabel ?? "Assigned, Out for delivery, Picked up";
  const sections = normalizeSections(input);
  const returnHandover = isOsHandoverDocument(input.documentTitle);
  const pageWidth = returnHandover ? RETURN_PAGE_WIDTH : PAGE_WIDTH;
  const pageHeight = returnHandover ? RETURN_PAGE_HEIGHT : PAGE_HEIGHT;
  const cols = returnHandover ? RETURN_COLS : PORTRAIT_COLS;
  const pageContext = (page: ReturnType<PDFDocument["addPage"]>, pageIndex: number, continued: boolean): PageContext => ({
    doc, page, fonts, y: pageHeight - 40, pageIndex, continued, glyphPathCache,
    pageWidth, pageHeight, cols, tableRight: pageWidth - MARGIN_X, marginBottom: MARGIN_BOTTOM, returnHandover,
  });
  const selectedRidersLabel = sections.map((section) => section.riderName).join(", ") || "-";

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const myanmarBytes = loadMyanmarFontBytes();
  const myanmarKit = fontkit.create(myanmarBytes);
  const myanmar = await doc.embedFont(myanmarBytes, { subset: true });
  const fonts: FontPair = { regular, bold, myanmar, myanmarKit };
  const glyphPathCache = new Map<number, string>();

  if (!sections.length) {
    const page = doc.addPage([pageWidth, pageHeight]);
    const ctx = pageContext(page, 0, false);
    drawBrandBar(ctx);
    drawText(ctx, "All Active Deliveries", MARGIN_X, pageHeight - 40, 12, true);
    drawText(ctx, "No riders selected.", MARGIN_X, pageHeight - 58, 9, false, BRAND.muted);
    drawFooter(ctx);
    return doc;
  }

  let pageIndex = 0;
  for (const section of sections) {
    const visibleParcels = returnHandover ? section.parcels : groupManifestParcels(section.parcels);
    const totals = totalsFor(visibleParcels, returnHandover);
    let page = doc.addPage([pageWidth, pageHeight]);
    let ctx = pageContext(page, pageIndex, false);
    startRiderPage(ctx, section, totals, generatedAt, statusesLabel, selectedRidersLabel, input.documentTitle, input.noteLabel, input.documentSubtitle);

    if (!section.parcels.length) {
      drawText(ctx, "No assigned parcels for this rider.", MARGIN_X, ctx.y - 8, 9, false, BRAND.muted);
      ctx.y -= 20;
    }

    for (const [index, parcel] of visibleParcels.entries()) {
      const firstLinked = Boolean(parcel.linkGroup && (index === 0 || visibleParcels[index - 1]?.linkGroup?.id !== parcel.linkGroup.id));
      const lastLinked = Boolean(parcel.linkGroup && (index === visibleParcels.length - 1 || visibleParcels[index + 1]?.linkGroup?.id !== parcel.linkGroup.id));
      const drawn = drawParcelRow(ctx, parcel, index, returnHandover, firstLinked, lastLinked);
      if (!drawn) {
        drawFooter(ctx, input.footerLabel);
        pageIndex += 1;
        page = doc.addPage([pageWidth, pageHeight]);
        ctx = pageContext(page, pageIndex, true);
        startRiderPage(ctx, section, totals, generatedAt, statusesLabel, selectedRidersLabel, input.documentTitle, input.noteLabel, input.documentSubtitle);
        drawParcelRow(ctx, parcel, index, returnHandover, firstLinked, lastLinked);
      }
    }

    if (ctx.y - 28 < ctx.marginBottom) {
      drawFooter(ctx, input.footerLabel);
      pageIndex += 1;
      page = doc.addPage([pageWidth, pageHeight]);
      ctx = pageContext(page, pageIndex, true);
      startRiderPage(ctx, section, totals, generatedAt, statusesLabel, selectedRidersLabel, input.documentTitle, input.noteLabel, input.documentSubtitle);
    }
    drawSectionTotals(ctx, totals, returnHandover);
    drawFooter(ctx, input.footerLabel);
    pageIndex += 1;
  }

  return doc;
}

export async function generateDispatchManifestPdf(input: ManifestInput) {
  const doc = await buildPdfDocument(input);
  return Buffer.from(await doc.save());
}

import { myanmarDigitsToAscii, type PdfTextItem } from "./manifest-text-parser.js";

export type ManifestField = "identity" | "customerName" | "phone" | "address" | "codAmount";
export type FieldConfidence = "high" | "review" | "missing";
export type ManifestEvidence = {
  reference: string;
  sourcePage: number;
  sourceRowIndex: number;
  sourcePages: number[];
  sourceText: string;
  rawText: string;
  originalAddress?: string;
  fieldConfidence: Record<ManifestField, FieldConfidence>;
  fieldReasons?: Partial<Record<ManifestField, string>>;
  amountKind: "COD" | "UNSPECIFIED";
  amountAssociation?: FieldConfidence;
  sourceTrackingNumber?: string;
};
export type StructuredManifestRow = {
  reference: string;
  orderId: string;
  customerName: string;
  address: string;
  phone: string;
  codAmount: number | null;
  sourcePage: number;
  evidence: ManifestEvidence;
};

function sortText(items: PdfTextItem[], raw = false) {
  const sorted = items.slice().sort((a, b) =>
    a.page - b.page || (Math.abs(a.y - b.y) < 2 ? a.x - b.x : b.y - a.y));
  let result = "";
  let previous: PdfTextItem | undefined;
  for (const item of sorted) {
    const contiguous = previous && previous.page === item.page && (
      (Math.abs(previous.y - item.y) < 2 && previous.width !== undefined && item.x - (previous.x + previous.width) < 1.5)
      || (/-$/.test(previous.str) && item.y < previous.y && previous.x <= item.x)
    );
    result += (result && !contiguous ? " " : "") + (raw ? item.rawStr ?? item.str : item.str);
    previous = item;
  }
  return result.replace(/\s+/g, " ").trim();
}

const median = (values: number[]) => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Embedded Myanmar fonts can leave isolated Latin glyphs or punctuation inside
// a word. Flag those artifacts, without treating valid Myanmar script as suspect.
export function suspiciousText(value: string) {
  // Flag malformed medial ordering and the damaged ward suffix seen in
  // embedded-font extraction. Keep the source text available for correction.
  return /[\uFFFD\u25cc]|[\u1000-\u1021]\u103b\u103a|ရပ်ကွပ်|[\u1000-\u109f][A-Za-z;<>#=][\u1000-\u109f]|[A-Za-z][\u1000-\u109f]{1,3}[A-Za-z]|(?<![A-Za-z])[A-Za-z](?=[\u1000-\u109f])|(?<=[\u1000-\u109f])[A-Za-z](?![A-Za-z])/u.test(value);
}

export function extractManifestPhones(value: string) {
  const normalized = myanmarDigitsToAscii(value).replace(/[‐‑–—]/g, "-");
  const pattern = /09(?:[ \t.\-]*\d){7,9}/g;
  const phones: string[] = [];
  const spans: Array<[number, number]> = [];
  // OCR and embedded fonts can confuse the letter O with zero. Leave it
  // untouched for review instead of inventing a phone number.
  let ambiguous = /(?:^|[^A-Za-z0-9])[Oo]9[. \t-]*\d/.test(normalized);
  for (const match of normalized.matchAll(pattern)) {
    const start = match.index!;
    const end = start + match[0].length;
    const previousEnd = spans.at(-1)?.[1];
    if (start > 0 && /\d/.test(normalized[start - 1]!) && previousEnd !== start) {
      ambiguous = true;
      continue;
    }
    if (/\d/.test(normalized[end] ?? "") && normalized.slice(end, end + 2) !== "09") {
      ambiguous = true;
      continue;
    }
    const phone = match[0].replace(/\D/g, "");
    if (phone.length < 10) ambiguous = true;
    if (!phones.includes(phone)) phones.push(phone);
    spans.push([start, end]);
  }
  let rest = value;
  // Remove only recognized phone spans and separators between consecutive
  // phones. Keep the original address untouched outside those spans.
  for (let i = spans.length - 1; i >= 0; i--) {
    let [start, end] = spans[i]!;
    while (i > 0 && /^[\s/,;]+$/u.test(value.slice(spans[i - 1]![1], start))) {
      start = spans[--i]![0];
    }
    const label = /(?:\bph(?:one)?|ဖုန်း)\s*[:.\-]?\s*$/iu.exec(value.slice(0, start));
    if (label) start = label.index;
    const left = rest.slice(0, start);
    const right = rest.slice(end);
    rest = left + (/[ \t]$/.test(left) && /^[ \t]/.test(right) ? right.replace(/^[ \t]+/, "") : right);
  }
  if (spans.length) rest = rest.trim();
  return { phones, rest, ambiguous };
}

function headerColumns(items: PdfTextItem[]) {
  const find = (pattern: RegExp) => items.find((item) => pattern.test(item.str.trim()));
  const no = find(/^(?:no\.?|#)$/i);
  const customer = find(/^customer(?:\s+name)?$/i);
  const address = find(/^(?:delivery\s+)?address$/i);
  const phone = find(/^(?:phone|telephone|mobile)(?:\s+number)?$/i);
  const amount = find(/^(?:cod(?:\s+amount)?|cash\s+on\s+delivery)$/i) ?? find(/^amount$/i);
  const order = find(/^(?:os\s+)?order\s*(?:no\.?|id|number|#)$/i);
  const tracking = find(/^tracking\s*(?:no\.?|id|number|#)$/i);
  if (!no || !customer || !address || !amount || !(no.x < customer.x && customer.x < address.x && address.x < amount.x)) return null;
  if (![customer, address, amount, ...(phone ? [phone] : [])].every((item) => item.page === no.page && Math.abs(item.y - no.y) < 5)) return null;
  if (phone && !(address.x < phone.x && phone.x < amount.x)) return null;
  const headings = items.filter((item) => item.page === no.page && Math.abs(item.y - no.y) < 5).sort((a, b) => a.x - b.x);
  // The owner confirmed that this issuer's exact Delivery Manifest layout
  // uses No. for the OS order ID. Other No. columns retain review semantics.
  const title = items.find((item) => item.page === no.page && item.str.trim().normalize("NFC") === "ရွှေနန်းမဒီ".normalize("NFC"));
  const manifestTitle = title && items.some((item) => item.page === title.page && Math.abs(item.y - title.y) < 5
    && /^[-—–]?\s*Delivery Manifest$/i.test(item.str.trim()));
  const confirmedOrderNumber = Boolean(title && manifestTitle && title.y > no.y
    && headings.length === 5 && headings[0] === no && /^No\.$/i.test(no.str.trim())
    && headings[1] === customer && headings[2] === address && headings[3] === phone
    && headings[4] === amount && /^Amount$/i.test(amount.str.trim()) && !order && !tracking);
  return { no, customer, address, phone, amount, order, tracking, headings, confirmedOrderNumber, kind: /^amount$/i.test(amount.str.trim()) ? "UNSPECIFIED" as const : "COD" as const };
}

function numericAmount(text: string) {
  const match = myanmarDigitsToAscii(text).trim().match(/^([\d,]+)(?:\s*(?:MMK|Ks))?$/i);
  if (!match || !/^\d+$|^\d{1,3}(?:,\d{3})+$/.test(match[1]!)) return null;
  const number = Number(match[1]!.replace(/,/g, ""));
  return Number.isSafeInteger(number) && number <= 2147483647 ? number : null;
}

/** Parse only identified columns. Unrecognized layouts require manual entry. */
export function parseStructuredManifest(items: PdfTextItem[]): StructuredManifestRow[] {
  const columns = headerColumns(items);
  if (!columns) return [];
  const { no, customer, address, phone, amount, order, tracking, headings } = columns;
  const precedingAmount = headings.filter((item) => item.x < amount.x).at(-1);
  const amountStart = precedingAmount ? (precedingAmount.x + amount.x) / 2 : address.x + (amount.x - address.x) * 0.75;
  const columnEnd = (x: number) => {
    const next = headings.find((item) => item.x > x + 2);
    return next === amount ? amountStart : next?.x ?? Infinity;
  };
  const pages = [...new Set(items.map((item) => item.page))].sort((a, b) => a - b);
  const blocks: Array<{ page: number; items: PdfTextItem[]; anchor?: PdfTextItem; unresolved?: boolean }> = [];
  for (const page of pages) {
    const all = items.filter((item) => item.page === page);
    const noiseY = all.filter((item) => /^(?:total\b|delivery rider\b|shop manager\b|page\s+\d|https?:)/i.test(item.str.trim())).map((item) => item.y);
    const body = all.filter((item) => item.y > 70 && (page !== no.page || item.y < no.y - 5)
      && !noiseY.some((y) => Math.abs(item.y - y) < 4)
      && item.x >= no.x - 12);
    const addressLines = body.filter((item) => item.x >= address.x - 2 && item.x < (phone?.x ?? amountStart) - 2)
      .map((item) => item.y).sort((a, b) => b - a);
    const lineYs = addressLines.filter((y, i) => !i || Math.abs(y - addressLines[i - 1]!) > 2);
    const gaps = lineYs.slice(1).map((y, i) => lineYs[i]! - y).filter((gap) => gap > 5 && gap < 24);
    const pitch = median(gaps) ?? 15;
    const sorted = body.slice().sort((a, b) => b.y - a.y);
    const groups: PdfTextItem[][] = [];
    for (const item of sorted) {
      const last = groups.at(-1);
      if (!last || last.at(-1)!.y - item.y > pitch * 1.45) groups.push([item]);
      else last.push(item);
    }
    for (const group of groups) {
      const anchors = group.filter((item) => item.x < customer.x - 5 && /^\d{1,5}$/.test(myanmarDigitsToAscii(item.str.trim())));
      if (anchors.length > 1) {
        // Keep the source for each anchor without assigning neighboring fields.
        for (const anchor of anchors) blocks.push({ page, items: group, anchor, unresolved: true });
        continue;
      }
      blocks.push({ page, items: group, ...(anchors[0] ? { anchor: anchors[0] } : {}) });
    }
  }
  const anchored = blocks.filter((block) => block.anchor);
  if (!blocks.length || anchored.length > 500) return [];
  const references = anchored.map((block) => myanmarDigitsToAscii(block.anchor!.str.trim()));
  const repeated = new Set(references.filter((reference, index) => references.indexOf(reference) !== index));
  for (const block of anchored) if (repeated.has(myanmarDigitsToAscii(block.anchor!.str.trim()))) block.unresolved = true;
  const continuations = new Map<number, PdfTextItem[]>();
  for (let i = 0; i < blocks.length; i++) {
    const fragment = blocks[i]!;
    if (fragment.anchor) continue;
    const before = blocks.slice(0, i).map((entry) => Boolean(entry.anchor)).lastIndexOf(true);
    const after = blocks.findIndex((entry, index) => index > i && entry.anchor);
    const priorOnPage = before >= 0 && blocks[before]!.page === fragment.page;
    const nextOnPage = after >= 0 && blocks[after]!.page === fragment.page;
    const target = priorOnPage && !nextOnPage ? after : !priorOnPage && nextOnPage ? before : -1;
    if (target < 0 || blocks[target]?.unresolved) {
      fragment.unresolved = true;
      continue;
    }
    continuations.set(target, [...(continuations.get(target) ?? []), ...fragment.items]);
  }
  const rows: StructuredManifestRow[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    if (block.unresolved) {
      const reference = `unresolved-p${block.page}-${i + 1}`;
      const sourceText = sortText(block.items);
      rows.push({ reference, orderId: "", customerName: "", address: "", phone: "", codAmount: null, sourcePage: block.page,
        evidence: { reference, sourcePage: block.page, sourceRowIndex: rows.length + 1, sourcePages: [block.page],
          sourceText, rawText: sortText(block.items, true), amountKind: columns.kind, amountAssociation: "missing",
          fieldConfidence: { identity: "review", customerName: "missing", phone: "missing", address: "missing", codAmount: "missing" } } });
      continue;
    }
    if (!block.anchor) continue;
    // A fragment at the bottom of a page precedes the next row's anchor.
    // A fragment at the top of a page continues the preceding row.
    const extra = continuations.get(i) ?? [];
    const group = [...block.items, ...extra];
    const customerItems = group.filter((item) => item.x >= customer.x - 2 && item.x < columnEnd(customer.x) - 2);
    const addressItems = group.filter((item) => item.x >= address.x - 2 && item.x < columnEnd(address.x) - 2);
    const phoneItems = phone ? group.filter((item) => item.x >= phone.x - 2 && item.x < Math.min(columnEnd(phone.x) - 2, amountStart) && !/^[—–-]$/.test(item.str.trim())) : [];
    const columnText = (heading: PdfTextItem | undefined) => heading ? sortText(group.filter((item) => item.x >= heading.x - 2 && item.x < columnEnd(heading.x) - 2)) : "";
    const nextAfterAmount = headings.find((item) => item.x > amount.x + 2);
    const amountEnd = nextAfterAmount ? (amount.x + nextAfterAmount.x) / 2 : Infinity;
    const amounts = block.items.filter((item) => item.x >= amountStart && item.x < amountEnd && numericAmount(item.str) !== null);
    const codAmount = amounts.length === 1 ? numericAmount(amounts[0]!.str) : null;
    const fromAddress = extractManifestPhones(sortText(addressItems));
    const fromPhone = extractManifestPhones(sortText(phoneItems));
    const phones = [...new Set([...fromAddress.phones, ...fromPhone.phones])];
    const extracted = { ...fromAddress, phones, ambiguous: fromAddress.ambiguous || fromPhone.ambiguous || Boolean(fromPhone.rest) };
    const customerName = sortText(customerItems);
    const crossedColumn = (start: number, end: number) => extra.some((item) => item.x >= start - 2 && item.x < end - 2);
    const crossedPhone = extra.some((item) => item.x >= address.x - 2 && item.x < amountStart
      && (extractManifestPhones(item.str).phones.length > 0 || extractManifestPhones(item.str).ambiguous
        || Boolean(phone && item.x >= phone.x - 2)));
    const sourcePages = [...new Set(group.map((item) => item.page))].sort((a, b) => a - b);
    const sourceNo = block.anchor.str.trim();
    const mappedOrderNo = columns.confirmedOrderNumber && /^\d+$/.test(myanmarDigitsToAscii(sourceNo)) ? myanmarDigitsToAscii(sourceNo) : "";
    const orderId = mappedOrderNo || columnText(order);
    const nameCrossed = crossedColumn(customer.x, columnEnd(customer.x));
    const addressCrossed = crossedColumn(address.x, columnEnd(address.x));
    const amountCrossed = crossedColumn(amountStart, amountEnd);
    const fieldReasons: Partial<Record<ManifestField, string>> = {};
    if (!orderId) fieldReasons.identity = "The source order number is not established";
    if (suspiciousText(customerName)) fieldReasons.customerName = "Possible damaged text glyph in customer name";
    else if (nameCrossed) fieldReasons.customerName = "Customer name spans a page boundary";
    if (extracted.ambiguous) fieldReasons.phone = "Phone digits or separators are ambiguous";
    else if (crossedPhone) fieldReasons.phone = "Phone spans a page boundary";
    if (suspiciousText(extracted.rest)) fieldReasons.address = "Possible damaged text glyph in address";
    else if (addressCrossed) fieldReasons.address = "Address spans a page boundary";
    if (amountCrossed) fieldReasons.codAmount = "Amount association crosses a page boundary";
    rows.push({
      reference: myanmarDigitsToAscii(sourceNo), orderId, customerName, address: extracted.rest,
      phone: extracted.phones.join(" / "), codAmount, sourcePage: block.page,
      evidence: {
        reference: myanmarDigitsToAscii(sourceNo), sourcePage: block.page, sourceRowIndex: rows.length + 1, sourcePages,
        sourceText: sourcePages.map((page) => `[Page ${page}] ${sortText(group.filter((item) => item.page === page))}`).join("\n"),
        rawText: sourcePages.map((page) => `[Page ${page}] ${sortText(group.filter((item) => item.page === page), true)}`).join("\n"),
        originalAddress: sortText(addressItems, true),
        amountKind: columns.kind, fieldReasons,
        amountAssociation: codAmount === null ? "missing" : amountCrossed ? "review" : "high",
        ...(tracking ? { sourceTrackingNumber: columnText(tracking) } : {}),
        fieldConfidence: {
          identity: orderId && !crossedColumn(no.x, customer.x) ? "high" : "review",
          customerName: !customerName ? "missing" : suspiciousText(customerName) || nameCrossed ? "review" : "high",
          phone: extracted.ambiguous || crossedPhone
            ? "review" : !extracted.phones.length ? "missing" : "high",
          address: !extracted.rest ? "missing" : suspiciousText(extracted.rest) || addressCrossed ? "review" : "high",
          codAmount: codAmount === null ? "missing" : columns.kind === "UNSPECIFIED" || amountCrossed ? "review" : "high",
        },
      },
    });
  }
  if (rows.length > 500) throw new Error("Manifest exceeds the supported row limit");
  return rows;
}

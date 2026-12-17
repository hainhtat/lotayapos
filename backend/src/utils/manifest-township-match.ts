type TownshipName = { id: string; nameEn: string; nameMy: string | null };
type Match = { kind: "MATCH" | "MULTIPLE" | "NONE"; townshipId: string | null };

const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("en").trim();
const compact = (value: string) => normalize(value).replace(/\s+/gu, "");
const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function townshipNames(township: TownshipName) {
  const names = [township.nameMy?.replace(/မြို့နယ်\s*$/u, ""), township.nameEn.replace(/\s+township\s*$/i, "")];
  // Preserve directional distinctions in common short forms.
  const dagon = township.nameEn.match(/^Dagon Myothit\s*\((North|South|East|Seikkan)\)$/i);
  if (dagon) {
    const directions: Record<string, string> = { north: "မြောက်", south: "တောင်", east: "အရှေ့", seikkan: "ဆိပ်ကမ်း" };
    const direction = dagon[1]!;
    names.push(`${directions[direction.toLowerCase()]}ဒဂုံ`, `${direction} Dagon`);
  }
  if (/^Hlaingtharya(?:r)?\s*\((East|West)\)$/i.test(township.nameEn))
    names.push("လှိုင်သာယာ", "Hlaingtharyar");
  return names;
}

/** Resolve only an unambiguous existing township, independently of customer history. */
export function matchManifestTownship(address: string, townships: TownshipName[]): Match {
  // Some embedded PDF fonts emit a dotted circle and misplaced medial.
  // Repair this exact glyph sequence for matching only when an explicit
  // township suffix follows. Never change the stored address.
  const matchingAddress = address.replace(/\u102d\u25cc\u103e\u102f(?=[\u1000-\u109f]{0,20}မြို့နယ်)/gu, "\u103e\u102d\u102f");
  const text = normalize(matchingAddress);
  const joined = compact(matchingAddress);
  const explicit: Array<{ id: string; start: number; end: number }> = [];
  const bare: Array<{ id: string; start: number; end: number }> = [];
  for (const township of townships) {
    const names = townshipNames(township);
    for (const name of names) {
      if (!name?.trim()) continue;
      const label = compact(name);
      if (label.length < 3) continue;
      // An explicit township suffix is stronger evidence than a bare place name.
      for (const suffix of ["မြို့နယ်"]) {
        const phrase = `${label}${suffix}`;
        let start = joined.indexOf(phrase);
        while (start !== -1) {
          explicit.push({ id: township.id, start, end: start + phrase.length });
          start = joined.indexOf(phrase, start + phrase.length);
        }
      }
      const english = new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}])${escapePattern(normalize(name))}\\s+township(?=$|[^\\p{L}\\p{M}\\p{N}])`, "gu");
      for (const match of text.matchAll(english)) {
        const end = compact(text.slice(0, match.index! + match[0].length)).length;
        explicit.push({ id: township.id, start: end - `${label}township`.length, end });
      }
      // Bare names must be delimited, so a street name containing a township
      // substring cannot silently assign a township.
      const normalizedName = normalize(name);
      // PDF text runs can insert spaces within a Myanmar township name.
      // Match those spaces without changing the stored address or accepting
      // arbitrary substrings of longer names.
      const namePattern = /[\u1000-\u109f]/u.test(normalizedName)
        ? [...normalizedName.replace(/\s+/gu, "")].map(escapePattern).join("\\s*")
        : escapePattern(normalizedName);
      const pattern = new RegExp(`(?:^|[\\s,၊။()\\-/]|ရပ်ကွက်|ရန်ကုန်)(${namePattern})(?=$|[\\s,၊။()\\-/]|[၀-၉]{1,3}ရပ်ကွက်)`, "gu");
      for (const match of text.matchAll(pattern)) {
        const end = match.index! + match[0].length;
        if (/^\s*(?:road\b|street\b|rd\b|market\b|hotel\b|လမ်း|ဈေး|စျေး|ဟိုတယ်)/iu.test(text.slice(end))) continue;
        bare.push({ id: township.id, start: end - match[1]!.length, end });
      }
    }
  }
  // Prefer the complete name when one township name is a suffix of another.
  const matches = explicit.length ? explicit : bare;
  const ids = new Set(matches.filter((entry) => !matches.some((other) =>
    other.start <= entry.start && other.end >= entry.end && (other.start < entry.start || other.end > entry.end))).map((entry) => entry.id));
  return ids.size === 1 ? { kind: "MATCH", townshipId: [...ids][0]! }
    : { kind: ids.size ? "MULTIPLE" : "NONE", townshipId: null };
}

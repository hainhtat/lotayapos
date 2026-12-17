import { matchManifestTownship } from "../src/utils/manifest-township-match.js";

const townships = [
  { id: "hlaing", nameEn: "Hlaing", nameMy: "လှိုင်" },
  { id: "tharyar", nameEn: "Hlaing Tharyar", nameMy: "လှိုင်သာယာ" },
  { id: "in", nameEn: "Insein", nameMy: "အင်းစိန်" },
];

test("matches an explicit Myanmar township without requiring customer history", () => {
  expect(matchManifestTownship("အမှတ် ၁၂ လှိုင်သာယာမြို့နယ်၊ ရန်ကုန်", townships))
    .toEqual({ kind: "MATCH", townshipId: "tharyar" });
  expect(matchManifestTownship("House 12, Insein Township", townships))
    .toEqual({ kind: "MATCH", townshipId: "in" });
});

test("does not guess from partial street names or ambiguous township names", () => {
  expect(matchManifestTownship("Hlaingtharyar Street", townships).kind).toBe("NONE");
  expect(matchManifestTownship("Hlaing Road", townships).kind).toBe("NONE");
  expect(matchManifestTownship("လှိုင် လမ်း", townships).kind).toBe("NONE");
  expect(matchManifestTownship("လှိုင်မြို့နယ်", [...townships,
    { id: "other", nameEn: "Other Hlaing", nameMy: "လှိုင်" }]).kind).toBe("MULTIPLE");
  expect(matchManifestTownship("Hlaing Township, Insein Township", townships).kind).toBe("MULTIPLE");
});

test("preserves direction for common short names and leaves undirected names ambiguous", () => {
  const places = [
    { id: "north", nameEn: "Dagon Myothit (North)", nameMy: "ဒဂုံမြို့သစ်(မြောက်ပိုင်း)" },
    { id: "east", nameEn: "Hlaingtharya (East)", nameMy: "လှိုင်သာယာ (အရှေ့ပိုင်း)" },
    { id: "west", nameEn: "Hlaingtharya (West)", nameMy: "လှိုင်သာယာ (အနောက်ပိုင်း)" },
  ];
  expect(matchManifestTownship("၃၀ ရပ်ကွက်မြောက်ဒဂုံ", places)).toEqual({ kind: "MATCH", townshipId: "north" });
  expect(matchManifestTownship("လှိုင်သာယာ", places).kind).toBe("MULTIPLE");
  expect(matchManifestTownship("လှိုင်သာယာ (အရှေ့ပိုင်း) မြို့နယ်", places)).toEqual({ kind: "MATCH", townshipId: "east" });
  expect(matchManifestTownship("FakeHlaing Township", townships).kind).toBe("NONE");
});

test("matches PDF-inserted spaces in Myanmar names without matching a street or changing the address", () => {
  const places = [
    { id: "ky", nameEn: "Kyeemyindaing", nameMy: "ကြည့်မြင်တိုင်" },
    { id: "north", nameEn: "Dagon Myothit (North)", nameMy: "ဒဂုံမြို့သစ်(မြောက်ပိုင်း)" },
  ];
  expect(matchManifestTownship("ပိတောက်လမ်း ကြည့်မြင် တိုင်", places)).toEqual({ kind: "MATCH", townshipId: "ky" });
  expect(matchManifestTownship("၃၀ရပ်ကွက် မြောက်ဒ ဂုံ", places)).toEqual({ kind: "MATCH", townshipId: "north" });
  expect(matchManifestTownship("ကြည့်မြင် တိုင် လမ်း", places).kind).toBe("NONE");
});

test("recognizes a ward boundary and repairs a known PDF glyph sequence only for explicit townships", () => {
  expect(matchManifestTownship("လမ်း လှိုင်၁၃ရပ်ကွက်", townships)).toEqual({ kind: "MATCH", townshipId: "hlaing" });
  expect(matchManifestTownship("လမ်း လှိုင်၁၃", townships).kind).toBe("NONE");
  expect(matchManifestTownship("လိ◌ှုင်မြို့နယ်၊ရန်ကုန်", townships)).toEqual({ kind: "MATCH", townshipId: "hlaing" });
  expect(matchManifestTownship("လိ◌ှုင် လမ်း", townships).kind).toBe("NONE");
});

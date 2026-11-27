import { writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

// Build-time sources only. BSC5 (Hoffleit & Warren, 1991) and IANA tz data
// are public domain. Pin revisions so a rebuild does not silently change sky.
const bscRoot =
  "https://raw.githubusercontent.com/brettonw/YaleBrightStarCatalog/abffb3b7223ae37e879b0a3ff5b49ad06aed5576/";
const tzRoot =
  "https://raw.githubusercontent.com/eggert/tz/84585da3a2db8cb439e1674f84cf637ac9df6aaa/";
async function text(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}
// Explicit HR cross-identifications, never nearest-position matching. IAU WGSN
// proper names; keep a compact selection of the brightest navigational stars.
const names = {
  2491: "Sirius",
  2326: "Canopus",
  5340: "Arcturus",
  7001: "Vega",
  1708: "Capella",
  1713: "Rigel",
  2943: "Procyon",
  2061: "Betelgeuse",
  472: "Achernar",
  7557: "Altair",
  1457: "Aldebaran",
  6134: "Antares",
  5056: "Spica",
  2990: "Pollux",
  8728: "Fomalhaut",
  7924: "Deneb",
  3982: "Regulus",
  424: "Polaris",
  5267: "Hadar",
  4730: "Acrux",
  4763: "Gacrux",
  4853: "Mimosa",
  5459: "Rigil Kentaurus",
  5460: "Toliman",
  6527: "Shaula",
  1790: "Bellatrix",
  3748: "Alphard",
  4301: "Dubhe",
  5191: "Alkaid",
  6879: "Kaus Australis",
  6556: "Rasalhague",
  8425: "Alnair",
  1903: "Alnilam",
  1948: "Alnitak",
  1852: "Mintaka",
  2004: "Saiph",
  2421: "Alhena",
  2891: "Castor",
  3165: "Naos",
  3685: "Avior",
  3634: "Suhail",
  3485: "Alsephina",
  188: "Diphda",
  99: "Ankaa",
  617: "Hamal",
  15: "Alpheratz",
  337: "Mirach",
  603: "Almach",
  21: "Caph",
  168: "Schedar",
  542: "Segin",
  4295: "Merak",
  4554: "Phecda",
  4660: "Megrez",
  4905: "Alioth",
  5054: "Mizar",
  5062: "Alcor",
  5291: "Thuban",
  6705: "Eltanin",
  6536: "Rastaban",
  6553: "Sargas",
  5953: "Dschubba",
  5984: "Acrab",
  6508: "Lesath",
  5793: "Alphecca",
  5506: "Izar",
  5681: "Nekkar",
  4825: "Porrima",
  4932: "Vindemiatrix",
  4534: "Denebola",
  4057: "Algieba",
  4031: "Adhafera",
  4357: "Zosma",
  1791: "Elnath",
  1017: "Mirfak",
  936: "Algol",
  1131: "Atik",
  1231: "Zaurak",
  897: "Acamar",
  1084: "Ran",
  1136: "Rana",
  544: "Mothallah",
  911: "Menkar",
  963: "Dalim",
  2088: "Menkalinan",
  1577: "Hassaleh",
  1641: "Haedus",
  1612: "Saclateni",
  2282: "Furud",
  2618: "Adhara",
  2693: "Wezen",
  2827: "Aludra",
  2294: "Mirzam",
  7194: "Ascella",
  7121: "Nunki",
  6859: "Kaus Media",
  6913: "Kaus Borealis",
  7264: "Albaldah",
  7310: "Altais",
  6396: "Aldhibah",
  7796: "Sadr",
  7417: "Albireo",
  7949: "Aljanah",
  4662: "Gienah",
  8162: "Alderamin",
  8974: "Errai",
  8308: "Enif",
  8781: "Markab",
  8775: "Scheat",
  39: "Algenib",
  8414: "Sadalmelik",
  8232: "Sadalsuud",
  8709: "Skat",
  8499: "Ancha",
};

const [catalogText, zonesText, backwardText] = await Promise.all([
  text(`${bscRoot}bsc5-orig.json`),
  text(`${tzRoot}zone1970.tab`),
  text(`${tzRoot}backward`),
]);

// The BSC Name field gives Flamsteed, Greek Bayer letter, component, and
// constellation. Keep each field as one byte; zero means no designation.
const greek = [
  "",
  "Alp",
  "Bet",
  "Gam",
  "Del",
  "Eps",
  "Zet",
  "Eta",
  "The",
  "Iot",
  "Kap",
  "Lam",
  "Mu",
  "Nu",
  "Xi",
  "Omi",
  "Pi",
  "Rho",
  "Sig",
  "Tau",
  "Ups",
  "Phi",
  "Chi",
  "Psi",
  "Ome",
];
const greekNames = [
  "",
  "ALPHA",
  "BETA",
  "GAMMA",
  "DELTA",
  "EPSILON",
  "ZETA",
  "ETA",
  "THETA",
  "IOTA",
  "KAPPA",
  "LAMBDA",
  "MU",
  "NU",
  "XI",
  "OMICRON",
  "PI",
  "RHO",
  "SIGMA",
  "TAU",
  "UPSILON",
  "PHI",
  "CHI",
  "PSI",
  "OMEGA",
];
const constellations = [""];
function designationFields(name) {
  if (!name) return [0, 0, 0, 0];
  const match =
    /^(\d*)\s*(Alp|Bet|Gam|Del|Eps|Zet|Eta|The|Iot|Kap|Lam|Mu|Nu|Xi|Omi|Pi|Rho|Sig|Tau|Ups|Phi|Chi|Psi|Ome)?\s*(\d?)\s*([A-Za-z]{3})$/.exec(
      name.trim(),
    );
  assert(match, `Unrecognized BSC designation: ${name}`);
  const constellation = match[4].toUpperCase();
  let constellationIndex = constellations.indexOf(constellation);
  if (constellationIndex < 0) {
    constellationIndex = constellations.length;
    constellations.push(constellation);
  }
  const fields = [
    match[2] ? greek.indexOf(match[2]) : 0,
    Number(match[3]),
    Number(match[1]),
    constellationIndex,
  ];
  assert(
    fields.every(
      (value) => Number.isInteger(value) && value >= 0 && value <= 255,
    ),
  );
  return fields;
}
function designation(hr, fields) {
  const [letter, component, flamsteed, constellation] = fields;
  if (letter)
    return `${greekNames[letter]}${component ? ` ${component}` : ""} ${constellations[constellation]}`;
  if (flamsteed) return `${flamsteed} ${constellations[constellation]}`;
  return `HR ${hr}`;
}
const stars = JSON.parse(catalogText)
  .filter(
    (s) =>
      s.RAh !== undefined &&
      s.DEd !== undefined &&
      s.Vmag !== undefined &&
      Number(s.Vmag) <= 6,
  )
  .map((s) => ({
    hr: Number(s.HR),
    ra: Number(s.RAh) + Number(s.RAm) / 60 + Number(s.RAs) / 3600,
    dec:
      (s["DE-"] === "-" ? -1 : 1) *
      (Number(s.DEd) + Number(s.DEm) / 60 + Number(s.DEs) / 3600),
    mag: Number(s.Vmag),
    bv: s["B-V"] === undefined ? 0.5 : Number(s["B-V"]),
    designation: designationFields(s.Name),
  }))
  .sort((a, b) => a.hr - b.hr);
assert(stars.length > 4900 && stars.length < 5500);
for (const s of stars)
  assert(
    [s.ra, s.dec, s.mag, s.bv].every(Number.isFinite) &&
      s.ra >= 0 &&
      s.ra < 24 &&
      Math.abs(s.dec) <= 90,
  );
const byHR = new Map(stars.map((s) => [s.hr, s]));
assert(
  Math.abs(byHR.get(2491).ra - 6.752) < 0.002 &&
    Math.abs(byHR.get(2491).dec + 16.72) < 0.02 &&
    byHR.get(2491).mag === -1.46,
);
assert(
  Math.abs(byHR.get(7001).ra - 18.616) < 0.002 &&
    Math.abs(byHR.get(7001).dec - 38.78) < 0.02,
);
assert(Math.abs(byHR.get(424).dec - 89.26) < 0.02);
assert.equal(designation(7001, byHR.get(7001).designation), "ALPHA LYR");
assert.equal(designation(2491, byHR.get(2491).designation), "ALPHA CMA");
assert.equal(designation(2061, byHR.get(2061).designation), "ALPHA ORI");
assert.equal(designation(8085, byHR.get(8085).designation), "61 CYG");
for (const hr of Object.keys(names))
  assert(byHR.has(Number(hr)), `Missing named HR ${hr}`);
const named = names;
assert(Object.keys(named).length >= 80 && Object.keys(named).length <= 120);
const packed = Buffer.alloc(stars.length * 10);
const designationData = Buffer.alloc(stars.length * 4);
stars.forEach((s, i) => {
  const p = i * 10;
  packed.writeUInt16LE(s.hr, p);
  packed.writeUInt16LE(Math.round((s.ra / 24) * 65535), p + 2);
  packed.writeInt16LE(Math.round(s.dec * 360), p + 4);
  packed.writeInt16LE(Math.round(s.mag * 100), p + 6);
  packed.writeInt16LE(Math.round(s.bv * 100), p + 8);
  designationData.set(s.designation, i * 4);
  assert.equal(
    designation(s.hr, [...designationData.subarray(i * 4, i * 4 + 4)]),
    designation(s.hr, s.designation),
  );
  assert.equal(packed.readUInt16LE(p), s.hr);
  assert(Math.abs((packed.readUInt16LE(p + 2) / 65535) * 24 - s.ra) < 0.0002);
  assert(Math.abs(packed.readInt16LE(p + 4) / 360 - s.dec) < 0.0014);
  assert(Math.abs(packed.readInt16LE(p + 6) / 100 - s.mag) < 0.0051);
  assert(Math.abs(packed.readInt16LE(p + 8) / 100 - s.bv) < 0.0051);
});
const starsSource = `// Generated by tools/build-sky-data.mjs. Public-domain Yale BSC5, J2000.\n// Records: HR u16, RA u16 (24h/65535), Dec i16 (1/360 deg), V and B-V i16 (0.01).\n// Designations: Bayer letter, component, Flamsteed, constellation (one byte each).\nexport const STAR_DATA = "${packed.toString("base64")}";\nexport const STAR_NAMES = ${JSON.stringify(named)};\nexport const STAR_DESIGNATIONS = "${designationData.toString("base64")}";\nexport const BAYER_LETTERS = ${JSON.stringify(greekNames)};\nexport const CONSTELLATIONS = ${JSON.stringify(constellations)};\n`;
assert(Buffer.byteLength(starsSource) < 110000);

function coordinate(value, degreeDigits) {
  const sign = value[0] === "-" ? -1 : 1;
  return (
    sign *
    (Number(value.slice(1, 1 + degreeDigits)) +
      Number(value.slice(1 + degreeDigits, 3 + degreeDigits)) / 60 +
      Number(value.slice(3 + degreeDigits) || 0) / 3600)
  );
}
const zones = new Map();
for (const line of zonesText.split("\n")) {
  if (!line || line.startsWith("#")) continue;
  const [, coords, zone] = line.split("\t");
  const split = coords.slice(1).search(/[+-]/) + 1;
  zones.set(zone, [
    coordinate(coords.slice(0, split), 2),
    coordinate(coords.slice(split), 3),
  ]);
}
for (const zone of ["Etc/UTC", "Etc/GMT", "UTC", "GMT"])
  zones.set(zone, [0, 0]);
const aliases = new Map();
for (const line of backwardText.split("\n")) {
  const match = /^Link\s+(\S+)\s+(\S+)/.exec(line);
  if (match) aliases.set(match[2], match[1]);
}
for (const [alias, target] of aliases) {
  let resolved = target;
  const seen = new Set([alias]);
  while (aliases.has(resolved)) {
    assert(!seen.has(resolved), "Cyclic timezone alias");
    seen.add(resolved);
    resolved = aliases.get(resolved);
  }
  assert(zones.has(resolved), `Unresolved timezone ${alias}: ${resolved}`);
  zones.set(alias, zones.get(resolved));
}
assert.deepEqual(zones.get("US/Eastern"), zones.get("America/New_York"));
assert.deepEqual(zones.get("Asia/Calcutta"), zones.get("Asia/Kolkata"));
const entries = [...zones].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
let previous = "";
const zoneNames = [];
const coordinates = Buffer.alloc(entries.length * 4);
entries.forEach(([name, coord], i) => {
  let prefix = 0;
  while (
    prefix < previous.length &&
    previous[prefix] === name[prefix] &&
    prefix < 35
  )
    prefix++;
  zoneNames.push(prefix.toString(36) + name.slice(prefix));
  coordinates.writeInt16LE(Math.round(coord[0] * 100), i * 4);
  coordinates.writeInt16LE(Math.round(coord[1] * 100), i * 4 + 2);
  previous = name;
});
const tzSource = `// Generated from public-domain IANA zone1970.tab and backward; pinned in generator.\n// Front-coded zone names; signed little-endian centidegree latitude/longitude.\nexport const ZONE_NAMES = ${JSON.stringify(zoneNames.join("\n"))};\nexport const ZONE_COORDS = "${coordinates.toString("base64")}";\n`;
assert(Buffer.byteLength(tzSource) < 12000);
await mkdir(new URL("../assets/js/", import.meta.url), { recursive: true });
await Promise.all([
  writeFile(
    new URL("../assets/js/stars-data.js", import.meta.url),
    starsSource,
  ),
  writeFile(new URL("../assets/js/tz-data.js", import.meta.url), tzSource),
]);
console.log(
  `Generated ${stars.length} stars (${Object.keys(named).length} named), ${entries.length} timezone references.`,
);

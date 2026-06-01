import { parse } from "node-html-parser";

export const NY_COUNTIES = ["Albany","Allegany","Bronx","Broome","Cattaraugus","Cayuga","Chautauqua","Chemung","Chenango","Clinton","Columbia","Cortland","Delaware","Dutchess","Erie","Essex","Franklin","Fulton","Genesee","Greene","Hamilton","Herkimer","Jefferson","Kings","Lewis","Livingston","Madison","Monroe","Montgomery","Nassau","New York","Niagara","Oneida","Onondaga","Ontario","Orange","Orleans","Oswego","Otsego","Putnam","Queens","Rensselaer","Richmond","Rockland","Saratoga","Schenectady","Schoharie","Schuyler","Seneca","St. Lawrence","Steuben","Suffolk","Sullivan","Tioga","Tompkins","Ulster","Warren","Washington","Wayne","Westchester","Wyoming","Yates"];

const countyRe = (c) => new RegExp(`\\b${c.replace(/[.]/g, "\\.")}\\b`);

export function parseTopicOptions(html) {
  const sel = parse(html).querySelector('select[name="topic"]');
  if (!sel) return [];
  const out = [];
  for (const opt of sel.querySelectorAll("option")) {
    const v = opt.getAttribute("value");
    const id = Number(v);
    if (!v || !Number.isInteger(id)) continue;
    const name = opt.text.replace(/\s+/g, " ").trim();
    if (name) out.push({ id, name });
  }
  return out;
}

export function topicIdFromFilename(filename) {
  const base = filename.replace(/^.*\//, "");
  const m = base.match(/^find-legal-help__(?:page-\d+_)?topic-(\d+)\.html$/);
  return m ? Number(m[1]) : null;
}

export function parseDirectoryOrgSlugs(html) {
  const root = parse(html);
  const main = root.querySelector("#content") ?? root;
  const slugs = [];
  for (const a of main.querySelectorAll('a[href*="/organization/"]')) {
    const m = (a.getAttribute("href") || "").match(/\/organization\/([^/?#"]+)/);
    if (m) slugs.push(m[1].replace(/\.html$/, ""));
  }
  return [...new Set(slugs)];
}

export function countiesFromLocationsServed(text) {
  const t = (text || "").replace(/\s+/g, " ");
  const matched = NY_COUNTIES.filter((c) => countyRe(c).test(t));
  const statewide = /state[\s-]?wide|all counties|entire state|new york state/i.test(t) || matched.length >= 40;
  return { counties: statewide ? [] : matched, statewide };
}

export function parseOrgRecord(html, slug) {
  const root = parse(html);
  let svc = {};
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(s.text);
      const nodes = data["@graph"] ?? (Array.isArray(data) ? data : [data]);
      const ls = nodes.find((n) => n && n["@type"] === "LegalService");
      if (ls) { svc = ls; break; }
    } catch { /* skip malformed JSON-LD */ }
  }
  const m = html.match(/Locations Served\s*<\/h3>([\s\S]*?)(?:<h3|<\/main)/i);
  const lsText = m ? parse(m[1]).text : "";
  const { counties, statewide } = countiesFromLocationsServed(lsText);
  const desc = (svc.description || "").replace(/\s+/g, " ").trim();
  // Some pages carry a placeholder/truncated description (e.g. "ORGANIZ"); a
  // too-short value isn't a usable blurb, so drop it (the card omits empty blurbs).
  const blurb = desc.length < 12 ? "" : desc.length > 200 ? desc.slice(0, 200).trimEnd() + "…" : desc;
  return {
    name: (svc.name || slug).trim(),
    url: `https://www.lawhelpny.org/organization/${slug}`,
    phone: svc.telephone || null,
    blurb,
    counties,
    statewide,
  };
}

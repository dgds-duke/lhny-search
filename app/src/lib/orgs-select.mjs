const BOROUGH_TO_COUNTY = {
  brooklyn: "Kings",
  manhattan: "New York",
  "staten island": "Richmond",
  bronx: "Bronx",
  queens: "Queens",
};

export function resolveCounty(input) {
  const s = (input || "").trim();
  if (!s) return "";
  const key = s.toLowerCase().replace(/\s+county$/, "").trim();
  return BOROUGH_TO_COUNTY[key] || s.replace(/\s+county$/i, "").trim();
}

export function inferTopic(results, directory) {
  for (const r of results || []) {
    const id = directory.issueUrlToTopicId?.[r.url];
    if (id) return id;
  }
  return null;
}

export function selectOrgs(directory, topicId, county, limit = 3) {
  if (topicId === null || topicId === undefined || topicId === "") return [];
  const slugs = directory.orgsByTopicId?.[String(topicId)] || [];
  const records = slugs.map((s) => directory.orgs[s]).filter(Boolean);
  const c = resolveCounty(county);
  if (!c) {
    // No county: lead with statewide orgs (relevant everywhere), then the rest,
    // so the default top-N isn't an arbitrary alphabetical slice.
    const statewide = records.filter((o) => o.statewide);
    const rest = records.filter((o) => !o.statewide);
    return [...statewide, ...rest].slice(0, limit);
  }
  const local = records.filter((o) => o.counties?.includes(c));
  const statewide = records.filter((o) => !o.counties?.includes(c) && o.statewide);
  return [...local, ...statewide].slice(0, limit);
}

// Total providers for a topic (across all counties) — for the "N providers" nudge.
export function countTopicOrgs(directory, topicId) {
  return directory.orgsByTopicId?.[String(topicId)]?.length ?? 0;
}

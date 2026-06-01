import { parse } from "node-html-parser";

export function relpathToKey(relpath) {
  return relpath.replace(/\.html?$/i, ".md");
}

export function relpathToUrl(relpath) {
  const noExt = relpath.replace(/\.html?$/i, "");
  return `https://www.lawhelpny.org/${noExt}`;
}

export function relpathToTopic(relpath) {
  // "issues/housing/eviction.html" -> "housing"
  // "issues/housing.html"          -> "housing"
  const parts = relpath.split("/");
  return parts.length > 2 ? parts[1] : (parts[1] ?? "").replace(/\.html?$/i, "");
}

export function extractTitle(html) {
  const root = parse(html);
  const title = root.querySelector("title")?.text ?? "";
  return title.replace(/\s*\|\s*LawHelpNY\s*$/i, "").trim();
}

export function extractMainText(html) {
  const root = parse(html);
  const main = root.querySelector("#content") ?? root.querySelector("main");
  if (!main) return "";
  main.querySelectorAll("script, style, nav, .topic-issue-nav").forEach((n) => n.remove());
  return main.structuredText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

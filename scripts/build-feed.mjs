#!/usr/bin/env node
// Cardano Ninja website feed builder. Zero dependencies, Node 18+.
//
// Pulls maintained phishing-domain lists, then writes:
//   <out>/meta.json      sources, counts, generated date, shard scheme
//   <out>/cardano.json   Cardano-related domains only (small; the site loads this by default)
//   <out>/all/00..ff.txt every domain, split into 256 shards by FNV-1a hash of the host
//                        (the site fetches one shard per lookup when "Cardano only" is off)
//
// Usage:  node scripts/build-feed.mjs <outDir> [--from <dir with local copies>]
// Exits non-zero, writing nothing, if a source fails or looks truncated.

import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SOURCES = [
  { id: "phishdestroy", name: "PhishDestroy destroylist", licence: "MIT", scope: "all", min: 50000,
    home: "https://github.com/phishdestroy/destroylist",
    url: "https://raw.githubusercontent.com/phishdestroy/destroylist/main/list.json",
    local: "phishdestroy-list.json", pick: (j) => j },
  { id: "phishdestroy-community", name: "PhishDestroy community feeds", licence: "MIT", scope: "cardano", min: 100000,
    home: "https://github.com/phishdestroy/destroylist",
    url: "https://raw.githubusercontent.com/phishdestroy/destroylist/main/community/blocklist.json",
    local: "phishdestroy-community.json", pick: (j) => j },
  { id: "metamask", name: "MetaMask eth-phishing-detect", licence: "DBAD", scope: "all", min: 20000,
    home: "https://github.com/MetaMask/eth-phishing-detect",
    url: "https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json",
    local: "metamask-config.json", pick: (j) => j.blacklist },
];
const WHITELIST_URL = "https://raw.githubusercontent.com/adabox-aio/cardano-shield/main/config/whitelist.json";
const SHARDS = 256;

// Same normalisation as host() in docs/index.html.
export function host(v) {
  v = String(v || "").trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^[^\/@]*@/, "");
  v = v.split(/[\/?#]/)[0].replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? v : "";
}
// Same hash as shard() in docs/index.html. FNV-1a 32-bit, low byte, two hex digits.
export function shard(h) {
  let x = 0x811c9dc5;
  for (let i = 0; i < h.length; i++) { x ^= h.charCodeAt(i); x = Math.imul(x, 0x01000193); }
  return ((x >>> 0) & 0xff).toString(16).padStart(2, "0");
}

async function getJSON(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "cardano-ninja-feed" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw new Error(url + ": " + e.message);
      await new Promise((ok) => setTimeout(ok, i * 5000));
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const out = args[0];
  if (!out) { console.error("usage: build-feed.mjs <outDir> [--from <dir>]"); process.exit(2); }
  const from = args.includes("--from") ? args[args.indexOf("--from") + 1] : null;
  const load = async (url, local) => (from ? JSON.parse(await readFile(path.join(from, local), "utf8")) : getJSON(url));

  const keywords = JSON.parse(await readFile(path.join(ROOT, "data", "cardano-keywords.json"), "utf8"));
  const kw = keywords.keywords.map((k) => String(k).toLowerCase()).filter(Boolean);
  const allow = new Set(keywords.allow.map(host).filter(Boolean));
  try {
    const wl = await load(WHITELIST_URL, "shield-whitelist.json");
    (wl.domains || []).map(host).filter(Boolean).forEach((d) => allow.add(d));
  } catch (e) { console.warn("whitelist unavailable, using built-in allow list only:", e.message); }
  const allowed = (h) => { for (let d = h; d.includes("."); d = d.slice(d.indexOf(".") + 1)) if (allow.has(d)) return true; return false; };
  const isCardano = (h) => kw.some((k) => h.includes(k));

  const all = new Map();      // host -> Set(source ids), "all" scope sources only
  const cardano = new Map();  // host -> Set(source ids), every source
  const meta = [];
  for (const s of SOURCES) {
    const raw = s.pick(await load(s.url, s.local));
    if (!Array.isArray(raw) || raw.length < s.min) throw new Error(`${s.id}: expected at least ${s.min} entries, got ${Array.isArray(raw) ? raw.length : typeof raw}`);
    let n = 0, c = 0;
    const tag = s.id.split("-")[0];
    for (const v of raw) {
      const h = host(v);
      if (!h || allowed(h)) continue;
      n++;
      if (s.scope === "all") { if (!all.has(h)) all.set(h, new Set()); all.get(h).add(tag); }
      if (isCardano(h)) { c++; if (!cardano.has(h)) cardano.set(h, new Set()); cardano.get(h).add(tag); }
    }
    meta.push({ id: s.id, name: s.name, licence: s.licence, home: s.home, url: s.url, scope: s.scope, domains: n, cardano: c });
    console.log(`${s.id}: ${n} domains, ${c} Cardano-related`);
  }
  if (cardano.size < 50) throw new Error("Cardano extract suspiciously small: " + cardano.size);

  const generated = new Date().toISOString();
  await rm(out, { recursive: true, force: true });
  await mkdir(path.join(out, "all"), { recursive: true });

  const cj = {};
  [...cardano.keys()].sort().forEach((h) => { cj[h] = [...cardano.get(h)].sort(); });
  await writeFile(path.join(out, "cardano.json"), JSON.stringify({ generated, count: cardano.size, domains: cj }));

  const buckets = Array.from({ length: SHARDS }, () => []);
  for (const [h, src] of all) buckets[parseInt(shard(h), 16)].push(h + " " + [...src].sort().join(","));
  for (let i = 0; i < SHARDS; i++)
    await writeFile(path.join(out, "all", i.toString(16).padStart(2, "0") + ".txt"), buckets[i].sort().join("\n") + "\n");

  await writeFile(path.join(out, "meta.json"), JSON.stringify({
    generated, counts: { cardano: cardano.size, all: all.size },
    shards: { count: SHARDS, hash: "fnv1a32 & 0xff, hex", path: "all/<hh>.txt", line: "<host> <source,source>" },
    keywords: kw, sources: meta,
  }, null, 2));
  await writeFile(path.join(out, "README.md"),
    "# Cardano Ninja website feed\n\nGenerated " + generated + " by scripts/build-feed.mjs. Do not edit; this branch is force-pushed daily.\n\n" +
    meta.map((m) => `- ${m.name} (${m.licence}): ${m.home}`).join("\n") + "\n");
  console.log(`wrote ${cardano.size} Cardano-related, ${all.size} total, ${SHARDS} shards -> ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => { console.error("FEED BUILD FAILED:", e.message); process.exit(1); });

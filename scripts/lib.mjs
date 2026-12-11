// Shared code for the list: read data/entries.yaml, check every entry, and render Markdown.
// Zero dependencies. Node.js 22+.

export const CATEGORIES = [
  { id: "llms", title: "Large Language Models", intro: "Chat and instruction models that read and write Arabic." },
  { id: "embeddings", title: "Embeddings and Search", intro: "Models that turn Arabic text into vectors, and rerankers for search and RAG." },
  { id: "ocr", title: "OCR", intro: "Text recognition for Arabic script in images, scans and PDFs." },
  { id: "speech-to-text", title: "Speech to Text", intro: "Speech recognition for Arabic audio." },
  { id: "text-to-speech", title: "Text to Speech", intro: "Voices that read Arabic text aloud." },
  { id: "translation", title: "Translation", intro: "Machine translation to and from Arabic." },
  { id: "datasets", title: "Datasets", intro: "Arabic text, speech and instruction data you can download." },
  { id: "benchmarks", title: "Benchmarks", intro: "Evaluation suites and leaderboards for Arabic." },
  { id: "libraries", title: "Libraries and Tools", intro: "Developer libraries for Arabic text processing." },
  { id: "mcp", title: "MCP Servers", intro: "Model Context Protocol servers with Arabic tools or content." },
];

export const ARABIC = {
  msa: "MSA",
  classical: "Classical",
  egyptian: "Egyptian",
  levantine: "Levantine",
  gulf: "Gulf",
  iraqi: "Iraqi",
  maghrebi: "Maghrebi",
  sudanese: "Sudanese",
  "multi-dialect": "dialects (not named)",
};

export const RUNS = { local: "offline", cloud: "cloud API", both: "offline or cloud API" };
export const COST = { free: "free", freemium: "free tier", paid: "paid" };
export const STATUS = { "coming-soon": "coming soon" };

const REQUIRED = ["name", "category", "description", "arabic", "license", "runs", "cost", "checked", "source"];
const OPTIONAL = ["url", "by_maintainer", "status", "note"];
const KNOWN = new Set([...REQUIRED, ...OPTIONAL]);
const MAX_DESCRIPTION = 160;

export class DataError extends Error {}

/** Parse one scalar: "double", 'single', [a, b], true/false, or plain text. */
function scalar(raw, lineNo) {
  const v = raw.trim();
  if (v === "") return "";
  if (v.startsWith('"')) {
    try {
      const s = JSON.parse(v);
      if (typeof s === "string") return s;
    } catch {}
    if (/"\s+#/.test(v)) throw new DataError(`line ${lineNo}: comments after a value are not supported; put them on their own line`);
    throw new DataError(`line ${lineNo}: bad double-quoted string: ${v}`);
  }
  if (v.startsWith("'")) {
    if (v.length < 2 || !v.endsWith("'")) throw new DataError(`line ${lineNo}: unclosed single-quoted string`);
    const inner = v.slice(1, -1);
    if (inner.replace(/''/g, "").includes("'")) throw new DataError(`line ${lineNo}: a single quote inside '...' must be doubled ('')`);
    return inner.replace(/''/g, "'");
  }
  if (v.startsWith("[")) {
    if (!v.endsWith("]")) throw new DataError(`line ${lineNo}: unclosed list: ${v}`);
    const body = v.slice(1, -1).trim();
    if (!body) return [];
    return body.split(",").map((part) => {
      const item = part.trim();
      if (!item || /^["'[\]]/.test(item)) throw new DataError(`line ${lineNo}: list items must be plain words: ${v}`);
      return item;
    });
  }
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^[&*!|>%@`{]/.test(v)) throw new DataError(`line ${lineNo}: unsupported YAML syntax: ${v}`);
  if (/\s#/.test(v)) throw new DataError(`line ${lineNo}: put text with " #" in double quotes`);
  if (/: /.test(v) || /^[-?,]/.test(v)) throw new DataError(`line ${lineNo}: put text that contains ": " or starts with - ? , in double quotes`);
  return v;
}

/**
 * Parse the small YAML subset used by data/entries.yaml: a top-level list of flat maps.
 * Values are plain or quoted strings, true/false, or inline lists of words.
 * Comments are whole lines that start with "#".
 */
export function parseEntries(text) {
  const entries = [];
  let current = null;
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    if (/^\s*(#.*)?$/.test(line)) return;
    if (line.includes("\t")) throw new DataError(`line ${lineNo}: use spaces, not tabs`);
    let m = line.match(/^- ([a-z_]+):(?: (.*))?$/);
    if (m) {
      current = { __line: lineNo };
      entries.push(current);
    } else {
      m = line.match(/^ {2}([a-z_]+):(?: (.*))?$/);
      if (!m) throw new DataError(`line ${lineNo}: expected "- key: value" or "  key: value", got: ${line.trim()}`);
      if (!current) throw new DataError(`line ${lineNo}: a key outside any entry`);
    }
    const [, key, value = ""] = m;
    if (key.startsWith("__")) throw new DataError(`line ${lineNo}: keys may not start with "__"`);
    if (Object.hasOwn(current, key)) throw new DataError(`line ${lineNo}: "${key}" appears twice in one entry`);
    current[key] = scalar(value, lineNo);
  });
  return entries;
}

function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function httpsUrl(s) {
  if (typeof s !== "string" || !s.startsWith("https://")) return false;
  try {
    const u = new URL(s);
    if (!u.hostname || u.username || u.password) return false;
    // Characters that would break a Markdown link target, and unbalanced parentheses.
    // "|" would also split a row of TABLE.md.
    if (/[\s<>"`\\[\]|]/.test(s)) return false;
    let depth = 0;
    for (const c of s) {
      if (c === "(") depth++;
      else if (c === ")" && --depth < 0) return false;
    }
    return depth === 0;
  } catch {
    return false;
  }
}

/** Normalise a URL for duplicate detection. */
function urlKey(s) {
  return s.toLowerCase().replace(/#.*$/, "").replace(/\/+$/, "");
}

/**
 * Check every entry. Returns a list of problems, each "name (line N): message".
 * @param {object[]} entries
 * @param {{ today?: string }} [options] today as YYYY-MM-DD, for the "not in the future" rule
 */
export function validateEntries(entries, options = {}) {
  // One day of slack after today (UTC), so a contributor ahead of UTC can use their own date.
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const latest = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const problems = [];
  const names = new Map();
  const urls = new Map();
  const categories = new Set(CATEGORIES.map((c) => c.id));
  for (const e of entries) {
    const where = `${typeof e.name === "string" && e.name ? e.name : "(no name)"} (line ${e.__line ?? "?"})`;
    const bad = (msg) => problems.push(`${where}: ${msg}`);
    for (const key of Object.keys(e)) if (key !== "__line" && !KNOWN.has(key)) bad(`unknown field "${key}"`);
    for (const key of REQUIRED) {
      const v = e[key];
      if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) bad(`missing "${key}"`);
    }
    for (const key of ["name", "description", "license", "note"]) {
      if (e[key] !== undefined && typeof e[key] !== "string") bad(`"${key}" must be text`);
      else if (typeof e[key] === "string" && INVISIBLE.test(e[key])) bad(`"${key}" must not contain invisible control or bidi characters`);
    }
    if (typeof e.name === "string" && e.name) {
      if (e.name !== e.name.trim() || /[[\]\n|\\*<>`]/.test(e.name)) bad('"name" must not contain [ ] | \\ * < > ` or extra spaces');
      const k = e.name.toLowerCase();
      if (names.has(k)) bad(`duplicate name (also on line ${names.get(k)})`);
      else names.set(k, e.__line);
    }
    if (e.category !== undefined && !categories.has(e.category)) {
      bad(`unknown category "${e.category}" (use one of: ${[...categories].join(", ")})`);
    }
    if (typeof e.description === "string" && e.description) {
      const d = e.description;
      if (!/^[A-Z0-9]/.test(d)) bad('"description" must start with an uppercase letter or a digit');
      if (!d.endsWith(".")) bad('"description" must end with a period');
      if (d.length > MAX_DESCRIPTION) bad(`"description" is ${d.length} characters (max ${MAX_DESCRIPTION})`);
      if (/[|\n\\<>`[\]]/.test(d)) bad('"description" must not contain | \\ < > ` [ ] or line breaks');
    }
    if (e.arabic !== undefined && e.arabic !== "") {
      if (!Array.isArray(e.arabic)) bad('"arabic" must be a list, for example [msa, gulf]');
      else {
        for (const a of e.arabic) if (!Object.hasOwn(ARABIC, a)) bad(`unknown Arabic variety "${a}" (use: ${Object.keys(ARABIC).join(", ")})`);
        if (new Set(e.arabic).size !== e.arabic.length) bad('"arabic" lists a variety twice');
        const named = e.arabic.filter((a) => a !== "msa" && a !== "classical" && a !== "multi-dialect");
        if (e.arabic.includes("multi-dialect") && named.length) bad('"arabic" lists named dialects, so it must not also list multi-dialect (dialects not named)');
      }
    }
    if (typeof e.license === "string" && /[|\n\\<>`[\]]/.test(e.license)) bad('"license" must not contain | \\ < > ` [ ]');
    if (e.runs !== undefined && !oneOf(RUNS, e.runs)) bad(`"runs" must be one of: ${Object.keys(RUNS).join(", ")}`);
    if (e.cost !== undefined && !oneOf(COST, e.cost)) bad(`"cost" must be one of: ${Object.keys(COST).join(", ")}`);
    if (e.checked !== undefined) {
      if (!validDate(e.checked)) bad('"checked" must be a real date written YYYY-MM-DD');
      else if (e.checked > latest) bad(`"checked" (${e.checked}) is in the future`);
    }
    if (e.source !== undefined && !httpsUrl(e.source)) bad('"source" must be an https:// URL');
    if (e.by_maintainer !== undefined && typeof e.by_maintainer !== "boolean") bad('"by_maintainer" must be true or false');
    if (e.status !== undefined && !oneOf(STATUS, e.status)) bad(`"status" must be one of: ${Object.keys(STATUS).join(", ")}`);
    if (e.url === undefined || e.url === "") {
      if (e.status !== "coming-soon") bad('missing "url" (only an entry with status: coming-soon may leave it out)');
    } else if (!httpsUrl(e.url)) bad('"url" must be an https:// URL');
    else {
      const k = urlKey(e.url);
      if (urls.has(k)) bad(`duplicate url (also on line ${urls.get(k)})`);
      else urls.set(k, e.__line);
    }
  }
  return problems;
}

/** Hidden characters: controls, and the bidi overrides and isolates that can reorder what a reader sees. */
const INVISIBLE = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

/** True when v is a string that is an own key of the table (not a list that converts to one). */
const oneOf = (table, v) => typeof v === "string" && Object.hasOwn(table, v);

const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/** Entries grouped by category, in category order, sorted by name. Empty categories are left out. */
export function groupEntries(entries) {
  return CATEGORIES.map((c) => ({ ...c, entries: entries.filter((e) => e.category === c.id).sort(byName) })).filter(
    (c) => c.entries.length > 0,
  );
}

/** GitHub-style heading anchor. */
export function anchor(title) {
  return title.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

export function arabicLabel(list) {
  return list.map((a) => ARABIC[a]).join(", ");
}

/** One awesome-style list line. */
export function renderItem(e) {
  // An unreleased tool has no url yet; it links to its source page and is marked "coming soon".
  const head = `[${e.name}](${e.url || e.source})`;
  const tags = [];
  if (e.by_maintainer) tags.push("by the maintainer of this list");
  if (e.status) tags.push(STATUS[e.status]);
  const marker = tags.length ? ` (${tags.join(", ")})` : "";
  const facts = [
    `**Arabic:** ${arabicLabel(e.arabic)}`,
    `**License:** ${e.license}`,
    `**Runs:** ${RUNS[e.runs]}`,
    `**Cost:** ${COST[e.cost]}`,
  ].join(" · ");
  return `- ${head}${marker} - ${e.description} ${facts}.`;
}

/** The generated part of README.md: Contents plus one section per category. */
export function renderList(entries) {
  const groups = groupEntries(entries);
  const out = ["## Contents", ""];
  for (const g of groups) out.push(`- [${g.title}](#${anchor(g.title)})`);
  for (const g of groups) {
    out.push("", `## ${g.title}`, "", `${g.intro}`, "");
    for (const e of g.entries) out.push(renderItem(e));
  }
  return out.join("\n");
}

function cell(s) {
  return String(s).replace(/\|/g, "\\|");
}

/** TABLE.md: every entry in one table per category, with the date it was checked. */
export function renderTable(entries) {
  const groups = groupEntries(entries);
  const total = groups.reduce((n, g) => n + g.entries.length, 0);
  const out = [
    "# Comparison Table",
    "",
    `All ${total} entries of [the list](README.md#readme) side by side. This file is generated from [data/entries.yaml](data/entries.yaml) by \`npm run build\`; do not edit it by hand.`,
    "",
    "**Runs** says whether you can run the tool on your own machine (offline) or only through a hosted API. **Checked** is the date someone last confirmed the facts on a public source, usually the project's own page.",
  ];
  for (const g of groups) {
    out.push("", `## ${g.title}`, "", "| Name | Arabic | License | Runs | Cost | Checked |", "| --- | --- | --- | --- | --- | --- |");
    for (const e of g.entries) {
      const status = e.status ? ` (${STATUS[e.status]})` : "";
      const name = `[${cell(e.name)}](${e.url || e.source})${status}`;
      out.push(`| ${name} | ${cell(arabicLabel(e.arabic))} | ${cell(e.license)} | ${RUNS[e.runs]} | ${COST[e.cost]} | [${e.checked}](${e.source}) |`);
    }
  }
  return out.join("\n") + "\n";
}

export const START = "<!-- list:start (generated by npm run build from data/entries.yaml; do not edit by hand) -->";
export const END = "<!-- list:end -->";

/** Replace the text between the START and END markers of the README. */
export function spliceReadme(readme, generated) {
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a === -1 || b === -1 || b < a) throw new DataError("README.md must contain the list:start and list:end markers, in that order");
  if (readme.indexOf(START, a + 1) !== -1 || readme.indexOf(END, b + 1) !== -1) throw new DataError("README.md has the list markers more than once");
  if (generated.includes("<!--")) throw new DataError("the generated list must not contain an HTML comment");
  return `${readme.slice(0, a + START.length)}\n\n${generated}\n\n${readme.slice(b)}`;
}

/** Every external link to check: each entry's url and source, plus links found in Markdown files. */
export function collectLinks(entries, markdownTexts = []) {
  const seen = new Map();
  const add = (url, from) => {
    if (url && /^https?:\/\//.test(url) && !seen.has(url)) seen.set(url, from);
  };
  // Entry URLs are taken as written: they were validated, and may end in ")".
  for (const e of entries) {
    add(e.url, `${e.name} (url)`);
    add(e.source, `${e.name} (source)`);
  }
  for (const { file, text } of markdownTexts) {
    // [text](url) and [text](url "title"), with balanced parentheses inside the url.
    for (const m of text.matchAll(/\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/g)) add(m[1], file);
    // [ref]: url reference definitions, and <url> autolinks.
    for (const m of text.matchAll(/^ {0,3}\[[^\]]+\]:\s*<?(https?:\/\/[^\s>]+)>?/gm)) add(m[1], file);
    for (const m of text.matchAll(/<(https?:\/\/[^>\s]+)>/g)) add(m[1], file);
  }
  return [...seen].map(([url, from]) => ({ url, from }));
}

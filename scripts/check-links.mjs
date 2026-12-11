#!/usr/bin/env node
// check-links: visit every link in data/entries.yaml and the hand-written Markdown files, and report dead ones.
// A link is dead when it answers 404 or 410, or its host does not exist. Other failures
// (403, 429, 5xx, timeouts) are warnings, because many sites block automated checks;
// --strict turns warnings into failures.
// Zero dependencies. Node.js 22+.

import { readFileSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEntries, collectLinks, DataError } from "./lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MARKDOWN = ["README.md", "CONTRIBUTING.md", "SECURITY.md", "CODE_OF_CONDUCT.md"];
const HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; awesome-arabic-ai-link-check/1.0)",
  accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
};
const DEAD_STATUS = new Set([404, 410]);
const DEAD_CODES = new Set(["ENOTFOUND", "EAI_NONAME", "ERR_INVALID_URL", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID", "DEPTH_ZERO_SELF_SIGNED_CERT"]);

const MAX_REDIRECTS = 5;

/**
 * False for hosts the checker must not visit: localhost, internal names, and IP literals in
 * loopback, private, link-local (cloud metadata), shared or unspecified ranges. A link list is
 * public data, so a link (or a redirect) to such a host is never a real entry. Names that
 * resolve to a private address are not caught here; the checker only reads status codes.
 */
export function isPublicHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local")) return false;
  const v4 = h.match(/^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
  }
  if (h.includes(":")) {
    // URL() writes an IPv4-mapped address in hex, for example ::ffff:7f00:1.
    if (h === "::" || h === "::1" || /^::ffff:/.test(h) || /^f[cd]/.test(h) || /^fe[89ab]/.test(h)) return false;
  }
  return true;
}

/** fetch, following redirects by hand so that every hop goes through isPublicHost. */
async function fetchChecked(url, init, fetchImpl) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = new URL(current);
    if (!/^https?:$/.test(u.protocol) || !isPublicHost(u.hostname)) return { blocked: `not checked: ${u.protocol === "http:" || u.protocol === "https:" ? "private or local address" : `${u.protocol} link`}${hop ? " after a redirect" : ""}` };
    const res = await fetchImpl(current, { ...init, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 ? res.headers?.get?.("location") : null;
    if (!location) return { res };
    if (res.body && typeof res.body.cancel === "function") res.body.cancel().catch(() => {});
    current = new URL(location, current).href;
  }
  return { blocked: `more than ${MAX_REDIRECTS} redirects` };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function errorCode(err) {
  let e = err;
  for (let i = 0; e && i < 5; i++) {
    // Check the name first: a timeout is a DOMException whose numeric code (23) means nothing here.
    if (e.name === "TimeoutError" || e.name === "AbortError") return "TIMEOUT";
    if (typeof e.code === "string") return e.code;
    e = e.cause;
  }
  return err?.name ?? "ERROR";
}

/** The wait a Retry-After header asks for, in milliseconds, capped at one minute. */
export function retryAfter(value) {
  if (!value) return null;
  const secs = /^\d+$/.test(value.trim()) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return Number.isFinite(secs) && secs > 0 ? Math.min(secs, 60) * 1000 : null;
}

/**
 * Check one URL. HEAD first; if the answer is not a success, try GET, since some servers
 * do not support HEAD. Retries once on timeouts, 429 and 5xx.
 * @returns {Promise<{ url: string, state: "ok" | "dead" | "warn", detail: string }>}
 */
export async function checkUrl(url, { fetchImpl = fetch, timeout = 20000, retryDelay = 2000 } = {}) {
  let last = "";
  let wait = retryDelay;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await sleep(wait);
    let status = 0;
    for (const method of ["HEAD", "GET"]) {
      try {
        // One timeout covers the whole chain of redirects.
        const { res, blocked } = await fetchChecked(url, { method, headers: HEADERS, signal: AbortSignal.timeout(timeout) }, fetchImpl);
        if (blocked) return { url, state: "warn", detail: blocked };
        status = res.status;
        if (status === 429) wait = Math.max(retryDelay, retryAfter(res.headers?.get?.("retry-after")) ?? 0);
        if (res.body && typeof res.body.cancel === "function") res.body.cancel().catch(() => {});
        if (status < 400) return { url, state: "ok", detail: String(status) };
      } catch (err) {
        const code = errorCode(err);
        // An unknown host is dead only if it is still unknown on the second try (DNS can hiccup).
        if (DEAD_CODES.has(code) && attempt > 0) return { url, state: "dead", detail: code };
        status = 0;
        last = code;
        if (code === "TIMEOUT" || DEAD_CODES.has(code)) break;
      }
    }
    if (status) {
      last = `HTTP ${status}`;
      if (DEAD_STATUS.has(status)) return { url, state: "dead", detail: last };
      if (status !== 429 && status < 500) break;
    }
  }
  return { url, state: "warn", detail: last || "no answer" };
}

/** Check many links with a small pool of workers. */
export async function checkAll(links, { concurrency = 8, ...opts } = {}) {
  const results = new Array(links.length);
  let next = 0;
  const worker = async () => {
    while (next < links.length) {
      const i = next++;
      results[i] = { ...(await checkUrl(links[i].url, opts)), from: links[i].from };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, links.length) }, worker));
  return results;
}

export function report(results) {
  const dead = results.filter((r) => r.state === "dead");
  const warn = results.filter((r) => r.state === "warn");
  const lines = [`Checked ${results.length} links: ${results.length - dead.length - warn.length} ok, ${dead.length} dead, ${warn.length} warning(s).`];
  if (dead.length) {
    lines.push("", "Dead links:");
    for (const r of dead) lines.push(`- ${r.url} (${r.detail}) in ${r.from}`);
  }
  if (warn.length) {
    lines.push("", "Warnings (could not confirm, often a site that blocks bots):");
    for (const r of warn) lines.push(`- ${r.url} (${r.detail}) in ${r.from}`);
  }
  return lines.join("\n");
}

/**
 * The repository's own GitHub URL, from package.json. Links to it (for example the issue
 * forms) are skipped: they do not exist before the first push, and they are not entries.
 */
export function ownRepoUrl(root) {
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const raw = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    const m = raw?.match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/);
    return m ? `https://github.com/${m[1]}` : null;
  } catch {
    return null;
  }
}

export function isOwnLink(url, self) {
  const u = url.toLowerCase();
  const s = self.toLowerCase();
  return u === s || (u.startsWith(s) && /^[/?#]/.test(u.slice(s.length)));
}

function parseArgs(argv) {
  const opts = { strict: false, report: null, concurrency: 8 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--strict") opts.strict = true;
    else if (a === "--report") {
      opts.report = argv[++i];
      if (!opts.report) throw new Error("--report needs a file name");
    } else if (a === "--concurrency") {
      opts.concurrency = Number(argv[++i]);
      if (!Number.isInteger(opts.concurrency) || opts.concurrency < 1 || opts.concurrency > 32) throw new Error("--concurrency must be a whole number from 1 to 32");
    } else throw new Error(`Unknown option: ${a}`);
  }
  return opts;
}

export async function main(argv = process.argv.slice(2), { root = ROOT, out = console, fetchImpl } = {}) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    out.error(`${err.message}\nUsage: node scripts/check-links.mjs [--strict] [--report file.md] [--concurrency 8]`);
    return 2;
  }
  let entries;
  try {
    entries = parseEntries(readFileSync(join(root, "data", "entries.yaml"), "utf8"));
  } catch (err) {
    if (!(err instanceof DataError)) throw err;
    out.error(`data/entries.yaml: ${err.message}`);
    return 1;
  }
  const texts = MARKDOWN.filter((f) => existsSync(join(root, f))).map((file) => ({ file, text: readFileSync(join(root, file), "utf8") }));
  const self = ownRepoUrl(root);
  const all = collectLinks(entries, texts);
  const links = self ? all.filter((l) => !isOwnLink(l.url, self)) : all;
  const results = await checkAll(links, { concurrency: opts.concurrency, ...(fetchImpl ? { fetchImpl } : {}) });
  const skipped = all.length - links.length;
  const text = report(results) + (skipped ? `\n\nSkipped ${skipped} link(s) to this repository itself (${self}).` : "");
  out.log(text);
  if (opts.report) writeFileSync(resolve(opts.report), `${text}\n`);
  const failed = results.some((r) => r.state === "dead" || (opts.strict && r.state === "warn"));
  return failed ? 1 : 0;
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = await main();

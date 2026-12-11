import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "./build.mjs";
import { checkFields } from "./check-fields.mjs";
import { checkUrl, checkAll, report, ownRepoUrl, isOwnLink, retryAfter, isPublicHost, main as checkLinks } from "./check-links.mjs";
import { START, END } from "./lib.mjs";

const ENTRY = `- name: Tool One
  url: https://example.com/one
  category: ocr
  description: Reads Arabic text in scans.
  arabic: [msa]
  license: Apache-2.0
  runs: local
  cost: free
  checked: 2026-12-01
  source: https://example.com/one/docs
`;

function quiet() {
  const logs = [];
  const errors = [];
  return { logs, errors, log: (s) => logs.push(s), error: (s) => errors.push(s) };
}

function project(data = ENTRY, readme = `# Awesome X\n\n${START}\n${END}\n\nfooter\n`) {
  const root = mkdtempSync(join(tmpdir(), "awesome-arabic-ai-"));
  mkdirSync(join(root, "data"));
  writeFileSync(join(root, "data", "entries.yaml"), data);
  writeFileSync(join(root, "README.md"), readme);
  return root;
}

test("build writes the list and the table, then --check passes", () => {
  const root = project();
  try {
    const out = quiet();
    assert.equal(build({ root, check: true, today: "2026-12-10" }, out), 1, "stale before the first build");
    assert.match(out.errors[0], /README.md and TABLE.md out of date/);
    assert.equal(build({ root, today: "2026-12-10" }, quiet()), 0);
    const readme = readFileSync(join(root, "README.md"), "utf8");
    assert.match(readme, /## Contents\n\n- \[OCR\]\(#ocr\)/);
    assert.match(readme, /- \[Tool One\]\(https:\/\/example.com\/one\) - Reads Arabic text in scans\./);
    assert.ok(readme.endsWith(`${END}\n\nfooter\n`));
    assert.match(readFileSync(join(root, "TABLE.md"), "utf8"), /\| \[Tool One\]/);
    const out2 = quiet();
    assert.equal(build({ root, check: true, today: "2026-12-10" }, out2), 0);
    assert.match(out2.logs[0], /match 1 entries/);
    const out3 = quiet();
    assert.equal(build({ root, today: "2026-12-10" }, out3), 0);
    assert.match(out3.logs[0], /Nothing changed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("build treats a CRLF README as up to date after a build", () => {
  const root = project();
  try {
    build({ root, today: "2026-12-10" }, quiet());
    const p = join(root, "README.md");
    writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
    const t = join(root, "TABLE.md");
    writeFileSync(t, readFileSync(t, "utf8").replace(/\n/g, "\r\n"));
    assert.equal(build({ root, check: true, today: "2026-12-10" }, quiet()), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("build refuses bad data and a README without markers", () => {
  for (const [data, readme, re] of [
    [ENTRY.replace("runs: local", "runs: somewhere"), undefined, /"runs"/],
    ["oops\n", undefined, /line 1/],
    [ENTRY, "# No markers\n", /markers/],
  ]) {
    const root = project(data, readme);
    try {
      const out = quiet();
      assert.equal(build({ root, today: "2026-12-10" }, out), 1);
      assert.match(out.errors.join("\n"), re);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("checkFields reports problems and counts", () => {
  const root = project(ENTRY + ENTRY.replace("Tool One", "Tool Two").replace(/example.com\/one\n/, "example.com/two\n").replace("ocr", "nope"));
  try {
    const out = quiet();
    assert.equal(checkFields({ file: join(root, "data", "entries.yaml"), today: "2026-12-10" }, out), 1);
    assert.match(out.errors.join("\n"), /Tool Two \(line 11\): unknown category "nope"/);
    const ok = project();
    const out2 = quiet();
    assert.equal(checkFields({ file: join(ok, "data", "entries.yaml"), today: "2026-12-10" }, out2), 0);
    assert.match(out2.logs[0], /all 1 entries are complete \(OCR 1\)/);
    rmSync(ok, { recursive: true, force: true });
    assert.equal(checkFields({ file: join(root, "missing.yaml") }, quiet()), 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A fake fetch: answers by URL, and records the methods it was asked for. */
function fakeFetch(table) {
  const calls = [];
  const impl = async (url, { method }) => {
    calls.push(`${method} ${url}`);
    const answer = table[url];
    if (answer instanceof Error) throw answer;
    const status = typeof answer === "function" ? answer(method, calls) : answer;
    return { status, body: null };
  };
  return { impl, calls };
}

const netError = (code) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });

test("checkUrl sorts answers into ok, dead and warn", async () => {
  const { impl, calls } = fakeFetch({
    "https://ok": 200,
    "https://gone": 404,
    "https://removed": 410,
    "https://blocked": 403,
    "https://nohost": netError("ENOTFOUND"),
    "https://reset": netError("ECONNRESET"),
    "https://headless": (m) => (m === "HEAD" ? 405 : 200),
    "https://busy": 503,
  });
  const run = (u) => checkUrl(u, { fetchImpl: impl, retryDelay: 0 });
  assert.deepEqual(await run("https://ok"), { url: "https://ok", state: "ok", detail: "200" });
  assert.equal((await run("https://gone")).state, "dead");
  assert.equal((await run("https://removed")).detail, "HTTP 410");
  assert.deepEqual(await run("https://blocked"), { url: "https://blocked", state: "warn", detail: "HTTP 403" });
  assert.deepEqual(await run("https://nohost"), { url: "https://nohost", state: "dead", detail: "ENOTFOUND" });
  assert.equal(calls.filter((c) => c.endsWith("https://nohost")).length, 2, "an unknown host is tried twice before it counts as dead");
  assert.deepEqual(await run("https://reset"), { url: "https://reset", state: "warn", detail: "ECONNRESET" });
  assert.equal((await run("https://headless")).state, "ok", "falls back to GET when HEAD is refused");
  assert.equal((await run("https://busy")).state, "warn");
  assert.equal(calls.filter((c) => c.endsWith("https://busy")).length, 4, "retries once on 5xx, with HEAD and GET each time");
  assert.equal(calls.filter((c) => c.endsWith("https://blocked")).length, 2, "no retry on 403");
});

test("checkUrl retries a timeout once, then warns", async () => {
  let n = 0;
  const impl = async () => {
    n++;
    // What AbortSignal.timeout really throws: a DOMException with a numeric code.
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };
  assert.deepEqual(await checkUrl("https://slow", { fetchImpl: impl, retryDelay: 0 }), { url: "https://slow", state: "warn", detail: "TIMEOUT" });
  assert.equal(n, 2, "one try per attempt, no GET after a HEAD timeout");
});

test("checkAll keeps the input order and the report lists dead links first", async () => {
  const { impl } = fakeFetch({ "https://a": 200, "https://b": 404, "https://c": 429 });
  const results = await checkAll(
    [{ url: "https://a", from: "A" }, { url: "https://b", from: "B (url)" }, { url: "https://c", from: "C" }],
    { fetchImpl: impl, retryDelay: 0, concurrency: 2 },
  );
  assert.deepEqual(results.map((r) => r.state), ["ok", "dead", "warn"]);
  const text = report(results);
  assert.match(text, /^Checked 3 links: 1 ok, 1 dead, 1 warning\(s\)\./);
  assert.match(text, /Dead links:\n- https:\/\/b \(HTTP 404\) in B \(url\)/);
  assert.ok(text.indexOf("Dead links") < text.indexOf("Warnings"));
});

test("check-links main fails on dead links, and on warnings only with --strict", async () => {
  const root = project();
  try {
    const run = (argv, table) => checkLinks(argv, { root, out: quiet(), fetchImpl: fakeFetch(table).impl });
    const okAll = { "https://example.com/one": 200, "https://example.com/one/docs": 200 };
    assert.equal(await run([], okAll), 0);
    assert.equal(await run([], { ...okAll, "https://example.com/one/docs": 404 }), 1);
    assert.equal(await run([], { ...okAll, "https://example.com/one": 403 }), 0);
    assert.equal(await run(["--strict"], { ...okAll, "https://example.com/one": 403 }), 1);
    const reportFile = join(root, "r.md");
    assert.equal(await run(["--report", reportFile], okAll), 0);
    assert.match(readFileSync(reportFile, "utf8"), /Checked 2 links: 2 ok/);
    assert.equal(await run(["--bogus"], okAll), 2);
    assert.equal(await run(["--concurrency", "0"], okAll), 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("links to the repository itself are skipped", async () => {
  const root = project(ENTRY, `# Awesome X\n\n${START}\n${END}\n\n[Add](https://github.com/me/list/issues/new?template=a.yml) [Other](https://github.com/me/list-two)\n`);
  try {
    writeFileSync(join(root, "package.json"), JSON.stringify({ repository: { type: "git", url: "git+https://github.com/me/list.git" } }));
    assert.equal(ownRepoUrl(root), "https://github.com/me/list");
    assert.ok(isOwnLink("https://github.com/Me/List#readme", "https://github.com/me/list"));
    assert.ok(isOwnLink("https://github.com/me/list", "https://github.com/me/list"));
    assert.ok(!isOwnLink("https://github.com/me/list-two", "https://github.com/me/list"));
    const { impl, calls } = fakeFetch({ "https://example.com/one": 200, "https://example.com/one/docs": 200, "https://github.com/me/list-two": 200 });
    const out = quiet();
    assert.equal(await checkLinks([], { root, out, fetchImpl: impl }), 0);
    assert.ok(!calls.some((c) => c.includes("github.com/me/list/")), "own link not fetched");
    assert.ok(calls.some((c) => c.includes("list-two")));
    assert.match(out.logs[0], /Skipped 1 link\(s\) to this repository itself \(https:\/\/github.com\/me\/list\)\./);
    assert.equal(ownRepoUrl(join(root, "nowhere")), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("checkUrl does not call a host dead after one DNS hiccup", async () => {
  let n = 0;
  const impl = async () => {
    if (n++ === 0) throw netError("ENOTFOUND");
    return { status: 200, body: null };
  };
  assert.equal((await checkUrl("https://flaky", { fetchImpl: impl, retryDelay: 0 })).state, "ok");
});

test("retryAfter reads seconds or a date, and caps the wait at a minute", () => {
  assert.equal(retryAfter("5"), 5000);
  assert.equal(retryAfter("600"), 60000);
  assert.equal(retryAfter(null), null);
  assert.equal(retryAfter("soon"), null);
  const later = new Date(Date.now() + 10000).toUTCString();
  assert.ok(retryAfter(later) > 5000 && retryAfter(later) <= 10000);
});

test("second review: the link checker never visits local or private addresses, even through a redirect", async () => {
  for (const host of ["localhost", "a.localhost", "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "[::1]", "[fe80::1]", "[fd00::1]", "[::ffff:127.0.0.1]", "metadata.google.internal"]) {
    assert.equal(isPublicHost(host), false, host);
  }
  for (const host of ["example.com", "8.8.8.8", "172.32.0.1", "[2606:4700::1111]"]) assert.equal(isPublicHost(host), true, host);

  const calls = [];
  const impl = async (url, init) => {
    calls.push(`${init.method} ${url} ${init.redirect}`);
    const redirects = { "https://jump.example/": "http://169.254.169.254/latest/meta-data/", "https://hop.example/": "/next", "https://hop.example/next": null };
    const to = redirects[url];
    if (to) return { status: 302, headers: new Headers({ location: to }), body: null };
    return { status: 200, headers: new Headers(), body: null };
  };
  const blocked = await checkUrl("https://jump.example/", { fetchImpl: impl, retryDelay: 0 });
  assert.equal(blocked.state, "warn");
  assert.match(blocked.detail, /private/);
  assert.ok(!calls.some((c) => c.includes("169.254")), calls.join("\n"));
  assert.ok(calls.every((c) => c.endsWith(" manual")), "redirects are followed by hand, so each hop is checked");
  assert.equal((await checkUrl("http://127.0.0.1:8080/", { fetchImpl: impl, retryDelay: 0 })).state, "warn");
  assert.ok(!calls.some((c) => c.includes("127.0.0.1")));
  assert.deepEqual(await checkUrl("https://hop.example/", { fetchImpl: impl, retryDelay: 0 }), { url: "https://hop.example/", state: "ok", detail: "200" });
  assert.ok(calls.includes("HEAD https://hop.example/next manual"), "a relative Location is resolved against the current URL");
});

test("second review: a redirect loop ends as a warning", async () => {
  const impl = async () => ({ status: 301, headers: new Headers({ location: "https://loop.example/" }), body: null });
  const r = await checkUrl("https://loop.example/", { fetchImpl: impl, retryDelay: 0 });
  assert.equal(r.state, "warn");
  assert.match(r.detail, /redirect/i);
});

test("check-fields: --help prints the usage, other options are usage errors", async () => {
  const { main } = await import("./check-fields.mjs");
  for (const flag of ["--help", "-h"]) {
    const out = quiet();
    assert.equal(main([flag], out), 0, flag);
    assert.match(out.logs.join("\n"), /^Usage: node scripts\/check-fields\.mjs \[file\]/);
    assert.deepEqual(out.errors, []);
  }
  const bad = quiet();
  assert.equal(main(["--wat"], bad), 2);
  assert.match(bad.errors.join("\n"), /Unknown option: --wat/);
  assert.doesNotMatch(bad.errors.join("\n"), /File not found/);
  const two = quiet();
  assert.equal(main(["a.yaml", "b.yaml"], two), 2);
  const root = project();
  try {
    const ok = quiet();
    assert.equal(main([join(root, "data", "entries.yaml")], ok), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

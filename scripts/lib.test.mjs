import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseEntries,
  validateEntries,
  renderItem,
  renderList,
  renderTable,
  spliceReadme,
  collectLinks,
  anchor,
  groupEntries,
  DataError,
  START,
  END,
  CATEGORIES,
} from "./lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const GOOD = `# A comment
- name: Tool One
  url: https://example.com/one
  category: llms
  description: Chat model for Arabic.
  arabic: [msa, gulf]
  license: Apache-2.0
  runs: local
  cost: free
  checked: 2026-12-10
  source: https://example.com/one/card
`;

const entry = (over = {}) => ({
  __line: 1,
  name: "Tool",
  url: "https://example.com/tool",
  category: "llms",
  description: "Chat model for Arabic.",
  arabic: ["msa"],
  license: "MIT",
  runs: "local",
  cost: "free",
  checked: "2026-12-10",
  source: "https://example.com/tool",
  ...over,
});

const TODAY = { today: "2026-12-10" };

test("parseEntries reads a list of flat maps", () => {
  const [e] = parseEntries(GOOD);
  assert.equal(e.name, "Tool One");
  assert.deepEqual(e.arabic, ["msa", "gulf"]);
  assert.equal(e.checked, "2026-12-10");
  assert.equal(e.__line, 2);
});

test("parseEntries handles quotes, booleans, empty lists, CRLF and a BOM", () => {
  const text = '\uFEFF- name: "A # b"\r\n  by_maintainer: true\r\n  note: \'it\'\'s\'\r\n  arabic: []\r\n';
  const [e] = parseEntries(text);
  assert.equal(e.name, "A # b");
  assert.equal(e.by_maintainer, true);
  assert.equal(e.note, "it's");
  assert.deepEqual(e.arabic, []);
});

test("parseEntries keeps URLs with # fragments only when quoted", () => {
  assert.throws(() => parseEntries("- url: https://a.b/c #x\n"), DataError);
  assert.equal(parseEntries("- url: https://a.b/c#x\n")[0].url, "https://a.b/c#x");
});

test("parseEntries rejects what it does not understand, with a line number", () => {
  const bad = [
    ["  name: x\n", /line 1: a key outside any entry/],
    ["- name: x\n    deep: y\n", /line 2/],
    ["- name: x\n\tcategory: y\n", /tabs/],
    ["- name: x\n  name: y\n", /appears twice/],
    ["- name: [a, \"b\"]\n", /plain words/],
    ["- name: [a, b\n", /unclosed list/],
    ['- name: "x\n', /double-quoted/],
    ["- name: 'x\n", /single-quoted/],
    ["- name: 'it's'\n", /doubled/],
    ["- name: &anchor x\n", /unsupported/],
    ["name: x\n", /expected/],
  ];
  for (const [text, re] of bad) assert.throws(() => parseEntries(text), re, text);
});

test("validateEntries accepts a complete entry", () => {
  assert.deepEqual(validateEntries(parseEntries(GOOD), TODAY), []);
});

test("validateEntries reports every missing field", () => {
  const problems = validateEntries([{ __line: 3, name: "X" }], TODAY);
  for (const key of ["category", "description", "arabic", "license", "runs", "cost", "checked", "source", "url"]) {
    assert.ok(problems.some((p) => p.includes(`"${key}"`)), key);
  }
  assert.ok(problems.every((p) => p.startsWith("X (line 3)")));
});

test("validateEntries checks allowed values", () => {
  const cases = [
    [{ category: "music" }, /unknown category/],
    [{ arabic: ["klingon"] }, /unknown Arabic variety/],
    [{ arabic: ["msa", "msa"] }, /twice/],
    [{ arabic: "msa" }, /must be a list/],
    [{ runs: "edge" }, /"runs"/],
    [{ cost: "cheap" }, /"cost"/],
    [{ checked: "2026-02-30" }, /real date/],
    [{ checked: "2027-01-01" }, /future/],
    [{ source: "http://example.com" }, /"source"/],
    [{ url: "ftp://example.com" }, /"url"/],
    [{ description: "lowercase start." }, /uppercase/],
    [{ description: "No period" }, /period/],
    [{ description: `A${"a".repeat(170)}.` }, /max 160/],
    [{ description: "Has | pipe." }, /"description" must not contain \|/],
    [{ license: "A | B" }, /"license"/],
    [{ name: "Bad [name]" }, /"name"/],
    [{ by_maintainer: "yes" }, /true or false/],
    [{ status: "beta" }, /"status"/],
    [{ extra: 1 }, /unknown field "extra"/],
    [{ name: 5 }, /"name" must be text/],
  ];
  for (const [over, re] of cases) {
    const problems = validateEntries([entry(over)], TODAY);
    assert.ok(problems.some((p) => re.test(p)), `${JSON.stringify(over)} -> ${problems.join("; ")}`);
  }
});

test("validateEntries finds duplicate names and URLs", () => {
  const problems = validateEntries(
    [entry({ name: "Same" }), entry({ name: "same", url: "https://example.com/tool/" }), entry({ name: "Other", __line: 9 })],
    TODAY,
  );
  assert.ok(problems.some((p) => /duplicate name/.test(p)));
  assert.equal(problems.filter((p) => /duplicate url/.test(p)).length, 2);
});

test("only a coming-soon entry may leave out its url", () => {
  const { url, ...noUrl } = entry();
  assert.ok(validateEntries([noUrl], TODAY).some((p) => /missing "url"/.test(p)));
  assert.deepEqual(validateEntries([{ ...noUrl, status: "coming-soon" }], TODAY), []);
});

test("renderItem writes one awesome-style line with the facts", () => {
  assert.equal(
    renderItem(entry({ arabic: ["msa", "egyptian"], runs: "both", cost: "freemium" })),
    "- [Tool](https://example.com/tool) - Chat model for Arabic. **Arabic:** MSA, Egyptian · **License:** MIT · **Runs:** offline or cloud API · **Cost:** free tier.",
  );
});

test("renderItem marks the maintainer's own tools and unreleased ones", () => {
  const line = renderItem(entry({ url: undefined, status: "coming-soon", by_maintainer: true }));
  assert.match(line, /^- \[Tool\]\(https:\/\/example.com\/tool\) \(by the maintainer of this list, coming soon\) - Chat model/);
});

test("renderList builds Contents and sections in category order, sorted by name", () => {
  const md = renderList([entry({ name: "beta" }), entry({ name: "Alpha", url: "https://a.example" }), entry({ name: "Zed", category: "ocr", url: "https://z.example" })]);
  assert.ok(md.startsWith("## Contents\n\n- [Large Language Models](#large-language-models)\n- [OCR](#ocr)"));
  assert.ok(md.indexOf("[Alpha]") < md.indexOf("[beta]"));
  assert.ok(md.indexOf("## Large Language Models") < md.indexOf("## OCR"));
  assert.ok(!md.includes("## Translation"), "empty categories are left out");
});

test("anchor matches GitHub heading anchors", () => {
  assert.equal(anchor("Embeddings and Search"), "embeddings-and-search");
  assert.equal(anchor("MCP Servers"), "mcp-servers");
  assert.equal(anchor("Speech to Text"), "speech-to-text");
});

test("renderTable lists every entry and links each date to its source", () => {
  const md = renderTable([entry({ license: "A\\B" }), entry({ name: "Soon", url: undefined, status: "coming-soon" })]);
  assert.match(md, /All 2 entries/);
  assert.match(md, /\| \[Tool\]\(https:\/\/example.com\/tool\) \| MSA \| A\\B \| offline \| free \| \[2026-12-10\]\(https:\/\/example.com\/tool\) \|/);
  assert.match(md, /\| \[Soon\]\(https:\/\/example.com\/tool\) \(coming soon\) \|/);
});

test("spliceReadme replaces only the text between the markers", () => {
  const readme = `top\n${START}\nold\n${END}\nbottom\n`;
  assert.equal(spliceReadme(readme, "new"), `top\n${START}\n\nnew\n\n${END}\nbottom\n`);
  assert.equal(spliceReadme(spliceReadme(readme, "new"), "new"), spliceReadme(readme, "new"), "running twice changes nothing");
  assert.throws(() => spliceReadme("no markers", "x"), DataError);
  assert.throws(() => spliceReadme(`${END}${START}`, "x"), DataError);
  assert.throws(() => spliceReadme(`${START}${END}${START}${END}`, "x"), /more than once/);
});

test("collectLinks takes entry urls, sources and Markdown links, without duplicates", () => {
  const links = collectLinks([entry(), entry({ name: "B", url: "https://b.example", source: "https://b.example/src" })], [
    { file: "README.md", text: "See [x](https://b.example) and <https://c.example/page>. Also [local](CONTRIBUTING.md)." },
  ]);
  assert.deepEqual(links.map((l) => l.url), ["https://example.com/tool", "https://b.example", "https://b.example/src", "https://c.example/page"]);
  assert.equal(links[0].from, "Tool (url)");
});

test("the real data file is complete and every category has entries", () => {
  const entries = parseEntries(readFileSync(join(ROOT, "data", "entries.yaml"), "utf8"));
  assert.deepEqual(validateEntries(entries), []);
  assert.equal(groupEntries(entries).length, CATEGORIES.length);
});

test("review fixes: parser edge cases", () => {
  assert.throws(() => parseEntries("- name: 'a'''b'\n"), /doubled/);
  assert.equal(parseEntries("- name: 'a''''b'\n")[0].name, "a''b");
  assert.throws(() => parseEntries('- name: "x" # c\n'), /comments after a value/);
  assert.throws(() => parseEntries("- description: Note: this works.\n"), /": "/);
  assert.throws(() => parseEntries("- name: - x\n"), /starts with/);
  assert.equal(parseEntries('- description: "Note: this works."\n')[0].description, "Note: this works.");
  assert.throws(() => parseEntries("- __proto__: x\n"), /"__"/);
});

test("review fixes: text that would break the Markdown is refused", () => {
  const cases = [
    [{ description: "Uses <!-- tags." }, /"description" must not contain/],
    [{ description: "Has <!-- list:end --> in it." }, /"description" must not contain/],
    [{ name: "Tool\\" }, /"name" must not contain/],
    [{ name: "<img src=x>" }, /"name" must not contain/],
    [{ name: "*Tool*" }, /"name" must not contain/],
    [{ license: "MIT](https://evil.example) [x" }, /"license" must not contain/],
    [{ url: "https://a.example/b)c" }, /"url"/],
    [{ url: "https://a.example/<b>" }, /"url"/],
    [{ url: "https://user:pw@a.example/" }, /"url"/],
    [{ source: "https://a.example/x\"y" }, /"source"/],
  ];
  for (const [over, re] of cases) {
    const problems = validateEntries([entry(over)], TODAY);
    assert.ok(problems.some((p) => re.test(p)), `${JSON.stringify(over)} -> ${problems.join("; ")}`);
  }
  assert.deepEqual(validateEntries([entry({ url: "https://en.wikipedia.org/wiki/Jais_(model)", name: "tts_arabic" })], TODAY), []);
  assert.throws(() => spliceReadme(`${START}\n${END}`, "x <!-- y"), /HTML comment/);
});

test("review fixes: checked may be one day ahead of UTC, not two", () => {
  assert.deepEqual(validateEntries([entry({ checked: "2026-12-11" })], TODAY), []);
  assert.ok(validateEntries([entry({ checked: "2026-12-12" })], TODAY).some((p) => /future/.test(p)));
  assert.deepEqual(validateEntries([entry({ checked: "2027-01-01" })], { today: "2026-12-31" }), []);
});

test("review fixes: coming-soon rendering is the same in README and table", () => {
  const empty = entry({ url: "", status: "coming-soon", source: "https://example.com/src" });
  assert.deepEqual(validateEntries([empty], TODAY), []);
  assert.match(renderItem(empty), /^- \[Tool\]\(https:\/\/example.com\/src\) \(coming soon\)/);
  assert.match(renderTable([empty]), /\| \[Tool\]\(https:\/\/example.com\/src\) \(coming soon\) \|/);
  const both = entry({ status: "coming-soon" });
  assert.match(renderItem(both), /\(coming soon\)/);
  assert.match(renderTable([both]), /\| \[Tool\]\(https:\/\/example.com\/tool\) \(coming soon\) \|/);
});

test("review fixes: links with parentheses, titles and reference definitions", () => {
  const links = collectLinks([entry({ url: "https://en.wikipedia.org/wiki/Jais_(model)" })], [
    { file: "README.md", text: 'See [w](https://w.example/a_(b)) and [t](https://t.example/p "Title").\n[ref]: https://r.example/x\n' },
  ]);
  assert.deepEqual(links.map((l) => l.url), [
    "https://en.wikipedia.org/wiki/Jais_(model)",
    "https://example.com/tool",
    "https://w.example/a_(b)",
    "https://t.example/p",
    "https://r.example/x",
  ]);
});

test("anchor keeps underscores, like GitHub", () => {
  assert.equal(anchor("Speech_to Text"), "speech_to-text");
});

test("the issue form lists exactly the categories of the list", () => {
  const form = readFileSync(join(ROOT, ".github", "ISSUE_TEMPLATE", "add-tool.yml"), "utf8");
  const block = form.slice(form.indexOf("id: category"), form.indexOf("validations:", form.indexOf("id: category")));
  const options = [...block.matchAll(/^ {8}- (.+)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(options, CATEGORIES.map((c) => c.title));
});

test("second review: a list or other non-text value for runs, cost or status is refused", () => {
  for (const key of ["runs", "cost"]) {
    const value = key === "runs" ? ["local"] : ["free"];
    const problems = validateEntries([entry({ [key]: value })], TODAY);
    assert.ok(problems.some((p) => p.includes(`"${key}" must be one of`)), `${key}: ${problems}`);
  }
  const status = validateEntries([entry({ status: ["coming-soon"] })], TODAY);
  assert.ok(status.some((p) => p.includes('"status" must be one of')), String(status));
});

test("second review: a | in a url or source is refused, since it would split a table row", () => {
  const problems = validateEntries([entry({ url: "https://example.com/a|b", source: "https://example.com/c|d" })], TODAY);
  assert.ok(problems.some((p) => p.includes('"url" must be an https:// URL')), String(problems));
  assert.ok(problems.some((p) => p.includes('"source" must be an https:// URL')), String(problems));
});

test("second review: dialects (not named) cannot sit next to named dialects", () => {
  const mixed = validateEntries([entry({ arabic: ["gulf", "multi-dialect"] })], TODAY);
  assert.ok(mixed.some((p) => p.includes("multi-dialect")), String(mixed));
  assert.deepEqual(validateEntries([entry({ arabic: ["msa", "classical", "multi-dialect"] })], TODAY), []);
});

test("second review: control and bidi override characters in text fields are refused", () => {
  for (const key of ["name", "description", "license"]) {
    const value = key === "description" ? "Chat model \u202Efor Arabic." : `Tool\u202E${key}`;
    const problems = validateEntries([entry({ [key]: value })], TODAY);
    assert.ok(problems.some((p) => p.includes("invisible")), `${key}: ${problems}`);
  }
});

test("the table, the issue form and the release checklist use the README's wording about sources", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const wording = "a public source, usually the project's own page";
  assert.ok(renderTable([entry()]).includes(`last confirmed the facts on ${wording}`));
  for (const file of ["README.md", "TABLE.md", "docs/RELEASE-CHECKLIST.md", ".github/ISSUE_TEMPLATE/add-tool.yml"]) {
    const text = readFileSync(join(root, file), "utf8");
    assert.ok(text.includes(wording), file);
  }
  const contributing = readFileSync(join(root, "CONTRIBUTING.md"), "utf8");
  assert.doesNotMatch(contributing, /A private note/);
});

test("scripts hold no literal invisible or direction characters", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  for (const file of ["scripts/lib.mjs", "scripts/lib.test.mjs", "scripts/build.mjs", "scripts/check-fields.mjs", "scripts/check-links.mjs"]) {
    assert.doesNotMatch(readFileSync(join(root, file), "utf8"), /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/, file);
  }
});

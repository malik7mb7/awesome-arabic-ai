#!/usr/bin/env node
// build: check data/entries.yaml, then write the list into README.md and the full table into TABLE.md.
// With --check, write nothing and fail if either file is out of date.
// Zero dependencies. Node.js 22+.

import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEntries, validateEntries, renderList, renderTable, spliceReadme, DataError } from "./lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function build({ root = ROOT, check = false, today } = {}, out = console) {
  const dataPath = join(root, "data", "entries.yaml");
  const readmePath = join(root, "README.md");
  const tablePath = join(root, "TABLE.md");
  let entries;
  try {
    entries = parseEntries(readFileSync(dataPath, "utf8"));
  } catch (err) {
    if (!(err instanceof DataError)) throw err;
    out.error(`data/entries.yaml: ${err.message}`);
    return 1;
  }
  const problems = validateEntries(entries, { today });
  if (problems.length) {
    out.error(`data/entries.yaml has ${problems.length} problem(s):`);
    for (const p of problems) out.error(`  - ${p}`);
    return 1;
  }
  const readme = readFileSync(readmePath, "utf8").replace(/\r\n/g, "\n");
  let nextReadme;
  try {
    nextReadme = spliceReadme(readme, renderList(entries));
  } catch (err) {
    if (!(err instanceof DataError)) throw err;
    out.error(err.message);
    return 1;
  }
  const nextTable = renderTable(entries);
  let table = "";
  try {
    table = readFileSync(tablePath, "utf8").replace(/\r\n/g, "\n");
  } catch {}
  const stale = [];
  if (nextReadme !== readme) stale.push("README.md");
  if (nextTable !== table) stale.push("TABLE.md");
  if (check) {
    if (stale.length) {
      out.error(`${stale.join(" and ")} out of date. Run "npm run build" and commit the result.`);
      return 1;
    }
    out.log(`build --check: README.md and TABLE.md match ${entries.length} entries.`);
    return 0;
  }
  if (stale.includes("README.md")) writeFileSync(readmePath, nextReadme);
  if (stale.includes("TABLE.md")) writeFileSync(tablePath, nextTable);
  out.log(`build: ${entries.length} entries. ${stale.length ? `Updated ${stale.join(" and ")}.` : "Nothing changed."}`);
  return 0;
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== "--check");
  if (unknown.length) {
    console.error(`Unknown option: ${unknown[0]}\nUsage: node scripts/build.mjs [--check]`);
    process.exitCode = 2;
  } else process.exitCode = build({ check: args.includes("--check") });
}

#!/usr/bin/env node
// check-fields: make sure every entry in data/entries.yaml has all its fields, with allowed values.
// Zero dependencies. Node.js 22+.

import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEntries, validateEntries, groupEntries, DataError } from "./lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function checkFields({ file = join(ROOT, "data", "entries.yaml"), today } = {}, out = console) {
  let entries;
  try {
    entries = parseEntries(readFileSync(file, "utf8"));
  } catch (err) {
    if (err instanceof DataError) {
      out.error(`entries.yaml: ${err.message}`);
      return 1;
    }
    if (err.code === "ENOENT") {
      out.error(`File not found: ${file}`);
      return 2;
    }
    throw err;
  }
  const problems = validateEntries(entries, { today });
  if (problems.length) {
    out.error(`check-fields: ${problems.length} problem(s) in ${entries.length} entries:`);
    for (const p of problems) out.error(`  - ${p}`);
    return 1;
  }
  const counts = groupEntries(entries).map((g) => `${g.title} ${g.entries.length}`).join(", ");
  out.log(`check-fields: all ${entries.length} entries are complete (${counts}).`);
  return 0;
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

export const USAGE = "Usage: node scripts/check-fields.mjs [file]\nChecks data/entries.yaml (or the given file). Exit codes: 0 complete, 1 problems found, 2 wrong usage or file not found.";

/** Command line: an optional file name, or --help. Returns the exit code. */
export function main(args, out = console) {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    out.log(USAGE);
    return 0;
  }
  const option = args.find((a) => a.startsWith("-"));
  if (option || args.length > 1) {
    out.error(`${option ? `Unknown option: ${option}` : "Give at most one file."}\n${USAGE}`);
    return 2;
  }
  return checkFields(args[0] ? { file: resolve(args[0]) } : {}, out);
}

if (isMain()) process.exitCode = main(process.argv.slice(2));

# Changelog

All notable changes to awesome-arabic-ai are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- README: the second link to `data/entries.yaml` is plain text, so `awesome-lint` reports no duplicate link.

## [0.1.0] - 2026-12-11

### Added

- 108 entries in 10 categories, checked on 2026-12-10 (a few rechecked on 2026-12-11) on a public source, usually the project's own page: Arabic support, license, offline or cloud, and cost.
- `data/entries.yaml` as the single source of the list, with README.md and TABLE.md generated from it by `npm run build`.
- Zero-dependency field check, link check and tests, run in CI on Ubuntu, Windows and macOS and, for links, every month.
- Issue forms to add a tool or fix an entry.
- License fields name the non-commercial weight licenses where they apply (Coqui TTS with XTTS-v2, tts_arabic), not only the code license.
- Tools whose every request goes to an online service are marked as cloud (for example Dorar Hadith MCP).
- The field check refuses a list for `runs`, `cost` or `status`, a `|` in a URL, `multi-dialect` next to named dialects, and hidden control or bidi characters. `node scripts/check-fields.mjs --help` prints its usage, and other options are usage errors (exit code 2).
- The link check follows redirects itself and never visits local or private addresses.
- TABLE.md, the issue form and the release checklist say, as the README does, that facts were checked on a public source, usually the project's own page.

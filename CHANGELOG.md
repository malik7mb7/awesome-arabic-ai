# Changelog

All notable changes to awesome-arabic-ai are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- 108 entries in 10 categories, checked on 2026-12-10 (a few rechecked on 2026-12-11) on a public source, usually the project's own page: Arabic support, license, offline or cloud, and cost.
- `data/entries.yaml` as the single source of the list, with README.md and TABLE.md generated from it by `npm run build`.
- Zero-dependency field check, link check and tests, run in CI and, for links, every month.
- Issue forms to add a tool or fix an entry.

### Fixed

- License fields of Coqui TTS with XTTS-v2 and tts_arabic now name the non-commercial weight licenses, not only the code license.
- Dorar Hadith MCP is marked as cloud, since every search goes to dorar.net.
- The field check refuses a list for `runs`, `cost` or `status`, a `|` in a URL, `multi-dialect` next to named dialects, and hidden control or bidi characters.
- The link check follows redirects itself and never visits local or private addresses.

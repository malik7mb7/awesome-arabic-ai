# Release checklist

Go through this list before you publish the list or tag a release.

## Data and scripts

- [ ] `npm test` passes on your machine.
- [ ] `npm run check:fields` passes.
- [ ] `npm run build:check` passes (README.md and TABLE.md match data/entries.yaml).
- [ ] `npm run check:links` reports no dead links. Look at the warnings by hand.
- [ ] CI passes on GitHub (Linux, Windows and macOS).

## The list

- [ ] Every entry was checked on a public source, usually the project's own page, and its `checked` date is current.
- [ ] No archived or deprecated project is listed.
- [ ] Entries marked `status: coming-soon` are either published now (add their `url` and remove the status) or still clearly marked.
- [ ] No affiliate, tracking or paid links.

## Awesome-list rules

Check the current rules at <https://github.com/sindresorhus/awesome/blob/main/pull_request_template.md> before you submit the list to Awesome.

- [ ] `awesome-lint` passes (`npx awesome-lint` in the repository folder).
- [ ] The default branch is `main`.
- [ ] The list has been public for at least 30 days before you submit it.
- [ ] The repository description is set, and the topics include `awesome` and `awesome-list`.
- [ ] No `License` heading in README.md (GitHub shows the license from the LICENSE file).
- [ ] When submitting, the pull request to sindresorhus/awesome is titled `Add Arabic AI`, and the entry links to `https://github.com/malik7mb7/awesome-arabic-ai#readme`.

## Files

- [ ] LICENSE (CC0 1.0, for the list) and scripts/LICENSE (MIT, for the scripts) are in place.
- [ ] CHANGELOG.md has an entry for this version.
- [ ] The version in `package.json` matches the changelog.

## Safety

- [ ] No secrets: no `.env` files, keys, tokens or passwords in the repository or its history.
- [ ] No private data: no personal emails or phone numbers.
- [ ] No paths from your own computer (like `C:\Users\...`).

## GitHub settings

- [ ] Description (the same as `package.json`): `A checked list of AI tools that work in Arabic, for builders: models, OCR, speech, embeddings, datasets and libraries, with dialect support, license and offline use.`
- [ ] Topics: `awesome`, `awesome-list`, `arabic`, `arabic-nlp`, `arabic-language`, `nlp`, `llm`, `machine-learning`, `artificial-intelligence`, `speech-recognition`, `text-to-speech`, `ocr`, `machine-translation`, `embeddings`, `datasets`, `mcp`, `dialects`.
- [ ] Private vulnerability reporting is on (Settings, then Security, then Private vulnerability reporting).
- [ ] Issues are on, with the labels `new entry` and `fix entry` (the issue forms and the monthly link check use them).

# Contributing

Thank you for helping builders find AI tools that really work in Arabic.

## What belongs on the list

- The tool, model, dataset or service works with Arabic, and its **own** page (repository, model card or official docs) says so.
- It is maintained and documented. Archived or deprecated projects are not listed.
- You can say which Arabic it supports (MSA, or named dialects), its license, whether it runs offline, and whether it is free.
- No paid placements, affiliate links or tracking links.

If you are not sure, open an issue with the [Add a tool](https://github.com/malik7mb7/awesome-arabic-ai/issues/new?template=add-tool.yml) form and we will check it together.

## Add or fix an entry

The list lives in [data/entries.yaml](data/entries.yaml). `README.md` and `TABLE.md` are generated from it, so do not edit the list part of those files by hand.

1. Fork the repository and create a branch from `main`.
2. Install Node.js 22 or newer. Nothing else is needed.
3. Add your entry to `data/entries.yaml`:

   ```yaml
   - name: Jais
     url: https://huggingface.co/inceptionai
     category: llms
     description: Arabic-English chat models in sizes from 590M to 70B parameters.
     arabic: [msa, egyptian]
     license: Apache-2.0
     runs: local
     cost: free
     checked: 2026-12-10
     source: https://huggingface.co/inceptionai/jais-family-30b-16k-chat
   ```

4. Rebuild the README and the table, then run the checks:

   ```bash
   npm run build
   npm run check:fields
   npm test
   ```

5. Open a pull request. In the description, say how you checked the facts.

## Fields

| Field | Required | Allowed values |
| --- | --- | --- |
| `name` | yes | The project's own name. |
| `url` | yes | Canonical `https://` link: repository, model card or product page. |
| `category` | yes | `llms`, `embeddings`, `ocr`, `speech-to-text`, `text-to-speech`, `translation`, `datasets`, `benchmarks`, `libraries`, `mcp` |
| `description` | yes | One objective sentence. Starts with a capital letter, ends with a period, at most 160 characters. No `\|`, `\`, `<`, `>`, `` ` ``, `[` or `]`. |
| `arabic` | yes | A list of: `msa`, `classical`, `egyptian`, `levantine`, `gulf`, `iraqi`, `maghrebi`, `sudanese`, `multi-dialect`. Only what the source states. If it just says "Arabic", use `[msa]`. Use `multi-dialect` only when the source names no dialect; do not mix it with named dialects. |
| `license` | yes | An SPDX id such as `Apache-2.0`, or the exact license name, or `Proprietary`. |
| `runs` | yes | `local` (runs offline), `cloud` (hosted API only), or `both`. |
| `cost` | yes | `free`, `freemium` (free tier, then paid), or `paid`. |
| `checked` | yes | The date you checked the facts, `YYYY-MM-DD`. |
| `source` | yes | The `https://` page where you saw the Arabic support and the license. |
| `by_maintainer` | no | `true` for tools made by the maintainer of this list. They are marked in the README. |
| `status` | no | `coming-soon` for a tool that is not published yet. Only such an entry may leave out `url`. |
| `note` | no | A note for maintainers. It is not shown in the README, but the data file is public. |

The data file uses a small part of YAML: one `- name:` line starts an entry, the other keys are indented by two spaces, lists are written `[a, b]`, and text that contains ` #` or `: `, or starts with a special character, goes in double quotes.

## Checks

| Command | What it does |
| --- | --- |
| `npm run build` | Checks the data, then writes the list into `README.md` and `TABLE.md`. |
| `npm run check:fields` | Fails if any entry misses a field or uses a value that is not allowed. |
| `npm run check:links` | Visits every link. Fails on dead links (404, 410, unknown host). Other errors are printed as warnings. |
| `npm test` | Runs the tests of the scripts. |
| `npm run readme:check` | Scores the README. |

CI runs all of these on every pull request. The link check there only reports, because any site can go down at any time; on the first day of every month it runs again and opens an issue if links stay dead.

## License

By contributing, you agree to dedicate your contribution to the public domain under [CC0 1.0](LICENSE). The scripts in `scripts/` are under the [MIT License](scripts/LICENSE).

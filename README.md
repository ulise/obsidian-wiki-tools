# LLM Wiki Tools

An Obsidian plugin for the human side of an LLM-maintained wiki.

Maintain an **LLM wiki** in Obsidian. It follows the pattern in Karpathy's
[LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f):
the LLM writes and maintains the wiki, and the human curates, reviews and asks
questions. The wiki is stored as an
[Open Knowledge Format (OKF)](https://github.com/open-knowledge-format/open-knowledge-format/blob/main/SPEC.md)
bundle.

In Karpathy's words, "Obsidian is the IDE; the LLM is the programmer; the wiki
is the codebase." This plugin covers the human side of that loop: seeing the
state of the wiki, signing off on pages, retiring them, and handing lint
findings back to the agent.

**The plugin contains no AI and makes no network requests.** Your agent
(Claude Code, Codex, OpenCode, …) writes the wiki. You use this plugin to
review it, change page status, retire pages and lint the wiki. Other community
plugins cover different parts of the loop: some put an LLM inside Obsidian,
others serve OKF bundles to agents over MCP. This plugin can be used alongside
them.

![Wiki explorer with status colors in the file tree](docs/images/explorer.png)

## Installation

- **Community plugins** (once listed): *Settings → Community plugins →
  Browse*, search for "LLM Wiki Tools", then *Install* and *Enable*.
- **Manual**: download `main.js`, `manifest.json` and `styles.css` from the
  [latest release](https://github.com/ulise/obsidian-wiki-tools/releases/latest) into
  `<vault>/.obsidian/plugins/llm-wiki-tools/`. Reload Obsidian and enable the
  plugin.

Then open the plugin settings. Set **Your actor** (e.g. `human:yourname`) and,
if your wiki is a subfolder of the vault, **Bundle root**. Open the explorer
from the ribbon (filter icon) or with the command *LLM Wiki Tools: Open wiki
explorer*.

## Features

| Feature | What it does |
|---|---|
| **Wiki explorer** (side panel) | Filters concepts by any frontmatter key (`type`, `status`, `classification`, `lang`, `tags`, … configurable), trust tier, freshness and free text. Lists them with status dot, type, trust and stale badges. Click to open, multi-select, run actions on the selection. |
| **File tree filter** | Toggle *Filter file tree* in the explorer (or the command *Toggle file tree filter*). Obsidian's file tree then shows only the pages that match the current filters, plus the folders that contain them, and a banner names the active filter. Closing the explorer or unticking the box restores the tree. |
| **File explorer coloring** | Shows a status dot (or colored name) for `draft` / `stable` / `deprecated` / unknown, ✓ for human-reviewed, ⌛ for stale, and strikes through deprecated pages. |
| **Status bar** | Status, trust tier and freshness of the active page. |
| **Page actions** | Available from the command palette, the file context menu (also on multi-selections) and the explorer. They are configurable in settings as JSON. Defaults: *Review: mark stable*, *Verify*, *Set back to draft*, *Deprecate…* (asks for `superseded_by`), *Set review date*, *Set stale_after from profile*, *Clear stale_after*. Each action can append an OKF `log.md` entry. |
| **Lint** | OKF conformance, Karpathy's mechanical health checks and project rules. Results are grouped by page and open at the reported line. *Copy report* gives Markdown to paste to your agent. |
| **Log entry** | Command to add a manual `* **Verb**: text` entry to today's section of `log.md`. |

### Screenshots

The screenshots show the fictional home-coffee wiki in [`demo-vault/`](demo-vault/).

**File tree filter**: only the draft pages remain in the tree; the banner names the filter.

![File tree filtered to draft pages](docs/images/tree-filter.png)

**Actions on a selection**: only the actions that apply to the selected pages are offered.

![Actions menu for three selected draft pages](docs/images/actions.png)

**Lint**: findings grouped by page, worst first; click a finding to open the page at that line.

![Lint view](docs/images/lint.png)

**Review: mark stable** changes only `status` and adds a `verified` event, nothing else in the
frontmatter, and appends an entry to `log.md`.

![Frontmatter before and after the review action](docs/images/review.png)

### What OKF semantics the plugin implements

- **Concept** = a non-reserved `.md` file with a non-empty `type`. `index.md`
  and `log.md` are never concepts, and dot-paths are outside the bundle (§3).
- **Status**: absent means `stable`. A value outside `draft|stable|deprecated`
  is *unknown*, which is not stable (§5.4).
- **Trust tier** comes only from *current* `verified` events (`at >=
  generated.at`): unverified → machine-confirmed → human-reviewed (only
  `human:` actors). A bare mapping counts as a one-item list (§5.2, §5.3).
  Pages edited after their last review are flagged *review outdated*.
- **Freshness**: stale when `now >= stale_after`. Unparseable values are
  *malformed* and never fresh (§5.5).
- **Links**: only `[text](target)` links count. A target is resolved
  root-relative (`/x.md`) or relative to the file. Path fields
  (`sources[].resource`, `superseded_by`, …) are graph edges too (§6).
  `[[wikilinks]]` are reported as non-OKF.
- **Edits are minimal**: only the lines of the key being changed are
  rewritten. Unknown keys, comments, flow mappings such as
  `generated: { by, at }`, and the body stay byte-identical (§4.0, §4.1).
  `generated.at` is never touched by a review or status change.

### Lint checks

OKF: `yaml-invalid`, `no-type`, `reserved-frontmatter`, `okf-version`,
`status-unknown`, `timestamp-invalid`, `generated-no-by`,
`verified-incomplete`, `source-no-resource`, `superseded-not-deprecated`,
`superseded-missing`, `deprecated-no-successor`, `stale`, `stale-malformed`,
`review-outdated`, `wikilink`, `footnote-unknown-source` (label = `sources[].id`,
optionally with a `-suffix`).

LLM-wiki hygiene: `orphan`, `broken-link` (to-do: a page still to write),
`no-outbound`, `not-in-index`, `dir-no-index`, `no-description`, `no-sources`.

Project and profile: `required-key`, `value-not-allowed`, `type-directory`,
`missing-section`, `stale-after-missing`.

Semantic checks (contradictions, superseded claims, data gaps) need reading
and judgment, so they stay with the LLM agent. Give it the copied report.

### Wiki profile (optional)

OKF has no type registry. Project rules can come from a YAML profile, such as
the example below. The plugin uses `langs`,
`directories` (directory → allowed types), `root_types`, `sections` (required
headings per type), `stale_after` (months per type) and `no_sources`. Set its
path in settings. On desktop it may be outside the vault, e.g.
`../wiki-profile.yaml`. On mobile it must be inside the vault.

```yaml
langs: [de, en]
directories:            # top-level folder → allowed types
  concepts: [Concept, Artifact]
  standards: [Standard]
  sources: [Source Summary]
root_types: [Glossary]
sections:               # required headings per type
  Concept: [Definition, See also]
stale_after:            # stale_after = generated.at + N months
  Standard: 24
no_sources: [Glossary]  # types exempt from the no-sources check
```

### Theming

Status colors are CSS variables: `--wiki-status-draft`, `--wiki-status-stable`,
`--wiki-status-deprecated` and `--wiki-status-unknown`. Change them with a CSS
snippet, e.g. `body { --wiki-status-draft: orange; }`, or with the
[Style Settings](https://github.com/mgmeyers/obsidian-style-settings) plugin.

## Example configuration

A repository with the agent instructions (`AGENTS.md`), the raw sources and
the wiki in a `wiki/` folder that is opened as its own vault:

| Setting | Value |
|---|---|
| Bundle root | *(empty: the vault is the `wiki/` folder)* |
| Your actor | `human:yourname` |
| Wiki profile | `../wiki-profile.yaml` |
| Required keys | `classification, generated` |
| Allowed values | `classification: public, internal` |

Log texts are templates, so they can be in the wiki's language. For example,
German for the review action: ``"{{links}} von `{{actor}}` geprüft: `status:
stable`, `verified` gesetzt."``

## Notes for reviewers

- **Frontmatter is edited without `FileManager.processFrontMatter`, on
  purpose.** OKF (§4.0) says tools must not re-serialize values they did not
  change, and must keep unknown keys (§4.1). `processFrontMatter` re-dumps
  the whole YAML block. Instead, `src/okf/frontmatter-edit.ts` rewrites only
  the lines of the key being changed, through `Vault.process`. Tests check
  that every other byte stays the same.
- **The file explorer is decorated and filtered through its DOM**
  (`.nav-file-title[data-path]`), because Obsidian has no API for this. Only
  data attributes and CSS classes are set, all styling is in `styles.css`, and
  everything is removed when the plugin unloads.
- **Node.js is used only to read a profile file outside the vault**, on
  desktop, behind `Platform.isDesktopApp`, through `require()` inside that guard. Every
  other file access goes through the Vault API.
- **All Markdown files are listed** (`Vault.getMarkdownFiles`) to build the
  page index that the explorer, the file tree colors and the lint work on.
  Files outside the configured bundle root and dot-paths are skipped.
- **The clipboard is only written, never read**: *Copy report* and the
  command *Copy lint report for the agent* put the lint report on it.
- No network access, no telemetry, no default hotkeys.

## Development

Requires Node.js 20.19 or later (for the Obsidian lint rules).

```bash
npm install
npm run dev            # watch build → main.js
npm run build          # typecheck + production build
npm run lint           # Obsidian's official plugin lint rules (eslint-plugin-obsidianmd)
npm test               # unit tests (pure OKF core)
npm run link-vault -- path/to/vault   # symlink main.js/manifest.json/styles.css into a vault
npm run demo           # the same for demo-vault/ (open that folder as a vault in Obsidian)

# smoke test against a real bundle (parses, lints, and dry-runs the review
# action on every page, asserting that only status/verified lines change)
WIKI_DIR=path/to/wiki WIKI_PROFILE=path/to/wiki-profile.yaml npx vitest run tests/bundle-smoke.test.ts
```

`demo-vault/` is a small, fictional home-coffee wiki that covers every status, trust tier and
freshness state and a handful of lint findings. Use it to try the plugin and to take screenshots.

### Releasing

1. `npm version patch` (or `minor` / `major`). This updates `package.json`,
   `manifest.json` and `versions.json`, commits, and creates a tag equal to
   the version (no `v` prefix).
2. `git push && git push --tags`. The *Release* workflow builds, lints,
   tests, checks that the tag matches `manifest.json`, and creates a **draft**
   release with `main.js`, `manifest.json` and `styles.css`.
3. Add release notes to the draft and publish it.

Then in Obsidian: reload, open *Settings → Community plugins*, and enable *LLM Wiki Tools*.

### Layout

```
src/okf/          pure OKF core, no Obsidian imports, unit-tested
  time.ts           §5.0 timestamps
  model.ts          status, trust tier, freshness, facet values
  paths.ts          §6 link/path resolution
  page.ts           parse a file → PageRecord (frontmatter, links, footnotes, headings)
  frontmatter-edit.ts  minimal line-based key edits (set / remove / append to list)
  log.ts            §9 log.md entries
  lint.ts           checks + Markdown report
  actions.ts        action definitions, templates, applying ops to text
  profile.ts        wiki profile parser
src/wiki/         Obsidian glue: in-memory index (store.ts), action runner
src/ui/           explorer view, lint view, file-explorer decorations, modals
src/main.ts       plugin wiring: views, commands, menus, status bar
src/settings.ts   settings + tab
tests/            vitest; bundle-smoke.test.ts runs against a real wiki
```

## Ideas for next steps

- "Ingest" helper: drop a source into `raw/`, create a Source Summary stub with frontmatter, and log the ingest.
- Regenerate a directory's `index.md` from concept `title`/`description` (OKF §8; keep the root frontmatter).
- Recent-activity view from `log.md` (`parseLog` exists).
- Graph-view coloring by status or trust.
- Per-action hotkeys are already possible through the generated commands (`Page: …`).

# LLM Wiki Tools — notes for coding agents

Obsidian plugin for maintaining LLM wikis (Karpathy's "LLM Wiki" pattern) stored as OKF bundles
(spec: https://github.com/open-knowledge-format/open-knowledge-format/blob/main/SPEC.md, currently v0.3).

- `src/okf/` is pure TypeScript: never import `obsidian` there. Everything OKF-specific lives there and is unit-tested.
- Frontmatter writes go through `src/okf/frontmatter-edit.ts` only. Never parse-and-dump the whole YAML block
  (OKF §4.0: do not re-serialize unchanged values; §4.1: keep unknown keys). Never touch `generated.at` on status/review edits.
- Treat absent/null/""/[] alike and accept single items for list fields (OKF §11.2).
- In View/Modal subclasses never name methods like Obsidian's undocumented internals (`open`, `close`, `load`, `unload`,
  `setState` unless overriding on purpose): a private `open()` in the lint view silently replaced `View.open` and the view never got attached.
  Use specific names (`openFinding`). Debug in a running Obsidian with its CLI: `obsidian vault=demo-vault dev:errors | eval code=... | dev:screenshot`.
- Before finishing: `npm run lint`, `npm run build` and `npm test`; if a real wiki is at hand also run the smoke test from README.md.
- When you start work on an issue, first move its card on the owner's board
  (https://github.com/users/ulise/projects/1) to **In progress**. New issues land in Backlog by
  themselves, closed ones in Done. Needs the `gh` scope `project`:
  ```sh
  id=$(gh project item-add 1 --owner ulise --url <issue-url> --format json -q .id)
  gh project item-edit --id "$id" --project-id PVT_kwHOADB8Vc4BwriH \
    --field-id PVTSSF_lAHOADB8Vc4BwriHzhum0-o --single-select-option-id 47fc9ee4
  ```

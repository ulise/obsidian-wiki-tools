# Agent instructions (wiki schema)

This vault is an LLM wiki in the sense of Karpathy's "LLM Wiki" pattern, stored as an
Open Knowledge Format (OKF) bundle.

- Every page has `type`, `classification` (public | internal) and `generated`.
- New and changed pages are `status: draft`. Only a human sets `stable` (via a review).
- Directories and the types they hold, required sections and `stale_after` periods are in
  `wiki-profile.yaml`.
- Link with markdown links and bundle-absolute paths: `[Brew ratio](/concepts/brew-ratio.md)`.
  No `[[wikilinks]]`.
- Cite with footnotes whose label is a `sources[].id`.
- Record every ingest, query, creation, review and deprecation in `log.md`, newest first.

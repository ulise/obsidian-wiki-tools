import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { applyOps, DEFAULT_ACTIONS, placeholdersOf, render, validateActions } from "../src/okf/actions";
import { lintBundle } from "../src/okf/lint";
import { parsePage } from "../src/okf/page";
import { parseProfile } from "../src/okf/profile";

const now = new Date("2026-12-16T12:00:00Z");
const page = (path: string, fm: string, body = "") => parsePage(path, `---\n${fm}\n---\n${body}`, now);

describe("lintBundle", () => {
	const bundle = [
		parsePage("index.md", '---\nokf_version: "0.3"\n---\n# W\n* [C](concepts/)\n', now),
		parsePage("concepts/index.md", "# Concepts\n* [A](a.md) - a\n", now),
		page("concepts/a.md", "type: Concept\ndescription: d\nsources:\n  - id: s1\n    resource: /sources/s1.md", "[B](/concepts/b.md) [^s1-p3] [^nope] [x](/concepts/missing.md)"),
		page("concepts/b.md", "type: Concept\nstatus: review\nstale_after: 2026-01-01\ngenerated: { by: x/y, at: 2026-10-01T10:00:00 }", "[[A]]"),
		parsePage("README.md", "# readme", now),
	];
	const codes = (path: string, opts = {}) =>
		lintBundle(bundle, { now, ...opts })
			.filter((f) => f.path === path)
			.map((f) => f.code);

	it("finds OKF problems", () => {
		expect(codes("concepts/b.md")).toEqual(expect.arrayContaining(["status-unknown", "stale", "timestamp-invalid", "wikilink"]));
		expect(codes("README.md")).toContain("no-type");
		expect(codes("README.md", { ignorePaths: ["README.md"] })).toEqual([]);
	});
	it("checks footnotes against sources ids (with page suffix)", () => {
		const f = lintBundle(bundle, { now }).filter((x) => x.code === "footnote-unknown-source");
		expect(f.map((x) => x.message)).toEqual(["[^nope] matches no sources[].id"]);
	});
	it("finds orphans, broken links and index listing", () => {
		expect(codes("concepts/a.md")).toContain("orphan");
		expect(codes("concepts/b.md")).not.toContain("orphan");
		expect(codes("concepts/a.md")).toContain("broken-link");
		expect(codes("concepts/b.md", { checkIndexListing: true })).toContain("not-in-index");
		expect(codes("concepts/a.md", { checkIndexListing: true })).not.toContain("not-in-index");
	});
	it("applies project rules and the profile", () => {
		const profile = parseProfile("directories:\n  concepts: [Concept]\nsections:\n  Concept: [Definition]\nstale_after:\n  Concept: 12\n");
		const c = codes("concepts/a.md", { profile, requiredKeys: ["classification"] });
		expect(c).toEqual(expect.arrayContaining(["missing-section", "stale-after-missing", "required-key"]));
	});
});

describe("actions", () => {
	const text = "---\ntype: Concept\nstatus: draft\ngenerated: { by: a/b, at: 2026-10-21T14:59:56Z }\n---\nbody\n";
	const ctx = { answers: {}, vars: { actor: "human:alice", now: "2026-12-16T12:00:00Z" } };

	it("review marks stable and appends a verification", () => {
		const review = DEFAULT_ACTIONS.find((a) => a.id === "review-stable")!;
		const r = applyOps(text, review.ops, ctx);
		const fm = parse(r.text.split("---")[1]);
		expect(fm.status).toBe("stable");
		expect(fm.verified).toEqual([{ by: "human:alice", at: "2026-12-16T12:00:00Z" }]);
		expect(r.text).toContain("generated: { by: a/b, at: 2026-10-21T14:59:56Z }");
	});
	it("skips ops whose optional prompt is empty", () => {
		const dep = DEFAULT_ACTIONS.find((a) => a.id === "deprecate")!;
		expect(placeholdersOf(dep)).toEqual([{ kind: "page", label: "Superseded by (optional)" }]);
		const r = applyOps(text, dep.ops, ctx);
		expect(r.skipped).toEqual(["superseded_by"]);
		expect(render(dep.log!.text, { answers: {}, vars: { links: "[X](/x.md)" } })).toBe("[X](/x.md) deprecated.");
		expect(render(dep.log!.text, { answers: { "page:Superseded by (optional)": "/y.md" }, vars: { links: "L" } })).toBe("L deprecated in favour of /y.md.");
	});
	it("does not apply when actor is unset", () => {
		const r = applyOps(text, DEFAULT_ACTIONS[1].ops, { answers: {}, vars: { actor: "", now: "x" } });
		expect(r.applied).toBe(0);
	});
	it("validates action JSON", () => {
		expect(validateActions(DEFAULT_ACTIONS)).toBeNull();
		expect(validateActions([{ id: "Bad id", name: "x", ops: [] }])).toMatch(/id/);
	});
});

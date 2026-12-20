/**
 * Smoke test against a real bundle. Skipped unless WIKI_DIR is set:
 *   WIKI_DIR=path/to/wiki WIKI_PROFILE=path/to/wiki-profile.yaml npx vitest run tests/bundle-smoke.test.ts
 * Prints a summary of findings; asserts only that everything parses.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { applyOps, DEFAULT_ACTIONS } from "../src/okf/actions";
import { lintBundle } from "../src/okf/lint";
import { asList } from "../src/okf/model";
import { parsePage } from "../src/okf/page";
import { parseProfile } from "../src/okf/profile";

const dir = process.env.WIKI_DIR;

function walk(d: string, out: string[] = []): string[] {
	for (const name of readdirSync(d)) {
		if (name.startsWith(".")) continue;
		const p = join(d, name);
		if (statSync(p).isDirectory()) walk(p, out);
		else if (name.endsWith(".md")) out.push(p);
	}
	return out;
}

describe.skipIf(!dir)("real bundle", () => {
	it("parses and lints", () => {
		const pages = walk(dir!).map((f) => parsePage(relative(dir!, f).split("\\").join("/"), readFileSync(f, "utf8")));
		const profile = process.env.WIKI_PROFILE ? parseProfile(readFileSync(process.env.WIKI_PROFILE, "utf8")) : null;
		const findings = lintBundle(pages, {
			profile,
			requiredKeys: ["classification", "generated"],
			allowedValues: { classification: ["public", "internal"] },
			checkIndexListing: true,
		});
		const byCode = new Map<string, number>();
		for (const f of findings) byCode.set(`${f.severity} ${f.code}`, (byCode.get(`${f.severity} ${f.code}`) ?? 0) + 1);
		const tiers = new Map<string, number>();
		for (const p of pages.filter((x) => x.kind === "concept")) tiers.set(`${p.status.effective}/${p.trust.tier}/${p.freshness.state}`, (tiers.get(`${p.status.effective}/${p.trust.tier}/${p.freshness.state}`) ?? 0) + 1);
		console.log(`${pages.length} files, ${pages.filter((p) => p.kind === "concept").length} concepts`);
		console.log([...tiers].sort().map(([k, v]) => `  ${v}\t${k}`).join("\n"));
		console.log([...byCode].sort().map(([k, v]) => `  ${v}\t${k}`).join("\n"));
		for (const f of findings.filter((x) => x.severity !== "info").slice(0, 25)) console.log(`  ${f.severity} ${f.path}:${f.line ?? ""} ${f.code} ${f.message}`);
		expect(pages.filter((p) => p.yamlError)).toEqual([]);
	});

	it("review action changes only status and verified lines on every real page", () => {
		const review = DEFAULT_ACTIONS.find((a) => a.id === "review-stable")!;
		const ctx = { answers: {}, vars: { actor: "human:test", now: "2030-01-01T00:00:00Z" } };
		let checked = 0;
		for (const f of walk(dir!)) {
			const text = readFileSync(f, "utf8");
			const before = parsePage("x.md", text);
			if (before.kind !== "concept") continue;
			const out = applyOps(text, review.ops, ctx).text;
			const after = parsePage("x.md", out);
			expect(after.yamlError).toBeUndefined();
			const { status: _s1, verified: v1, ...rest1 } = before.fm!;
			const { status: s2, verified: v2, ...rest2 } = after.fm!;
			expect(rest2).toEqual(rest1);
			expect(s2).toBe("stable");
			expect(v2).toEqual([...asList(v1), { by: "human:test", at: "2030-01-01T00:00:00Z" }]);
			// Line-level diff: every removed line is a status/verified line.
			const added = out.split("\n").filter((l) => !text.split("\n").includes(l));
			const removed = text.split("\n").filter((l) => !out.split("\n").includes(l));
			for (const l of removed) expect(l).toMatch(/^(status|verified):|^\s+- \{ ?by:/);
			for (const l of added) expect(l).toMatch(/^(status|verified):|^\s+- \{ by:/);
			expect(after.trust.tier).toBe("human-reviewed");
			checked++;
		}
		console.log(`review action verified on ${checked} pages`);
	});
});

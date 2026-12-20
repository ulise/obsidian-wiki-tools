/**
 * Mechanical wiki health checks. Three groups:
 *  - OKF v0.3 conformance and consumer rules (§3–§9, §11)
 *  - LLM-wiki hygiene from Karpathy's "LLM Wiki" (orphans, missing pages,
 *    stale claims, missing cross-references)
 *  - project rules from settings and an optional wiki profile
 * Semantic checks (contradictions, data gaps) stay with the LLM agent; the
 * report is meant to be handed to it.
 */
import { asList, asString, freshnessOf, isMapping } from "./model";
import { PageRecord } from "./page";
import { basename, dirname, resolveTarget } from "./paths";
import { WikiProfile } from "./profile";
import { addMonthsDate, isAbsent, parseTimestamp } from "./time";

export type Severity = "error" | "warning" | "info";

export interface Finding {
	path: string;
	line?: number;
	severity: Severity;
	code: string;
	message: string;
}

export interface LintOptions {
	now?: Date;
	profile?: WikiProfile | null;
	/** Keys every concept must have, beyond OKF's `type` (e.g. classification, generated). */
	requiredKeys?: string[];
	/** Allowed values per key, e.g. { classification: ["public", "internal"] }. */
	allowedValues?: Record<string, string[]>;
	/** Report concepts not listed in their directory's index.md. */
	checkIndexListing?: boolean;
	/** Bundle paths (exact or "dir/" prefixes) that are not wiki pages (README.md, AGENTS.md …). */
	ignorePaths?: string[];
	/** Disabled finding codes. */
	disabled?: string[];
}

export const FINDING_CODES: Record<string, string> = {
	"yaml-invalid": "Frontmatter does not parse as a YAML mapping (OKF §4.0)",
	"no-type": "Markdown file without `type` is not a concept (OKF §3.2)",
	"reserved-frontmatter": "Subdirectory index.md and log.md have no frontmatter (OKF §8, §9)",
	"okf-version": "Root index.md should declare okf_version (OKF §8.1)",
	"status-unknown": "Status outside draft|stable|deprecated is treated as not stable (OKF §5.4)",
	"timestamp-invalid": "Timestamp is not an RFC 3339 date-time with offset or a date (OKF §5.0)",
	"generated-no-by": "generated needs `by` (OKF §5.2)",
	"verified-incomplete": "Verification event without `by` or valid `at` is ignored (OKF §5.2)",
	"source-no-resource": "sources[] entry without `resource` is ignored (OKF §5.1)",
	"superseded-not-deprecated": "superseded_by is only meaningful with status: deprecated (OKF §5.4)",
	"superseded-missing": "superseded_by does not resolve to a concept",
	"deprecated-no-successor": "Deprecated concept without superseded_by",
	"stale": "Past stale_after: check again (OKF §5.5)",
	"stale-malformed": "stale_after cannot be parsed and is never fresh (OKF §5.5)",
	"review-outdated": "Verified before the last content change; trust tier dropped",
	"wikilink": "[[wikilinks]] are not OKF links; use [text](path.md) (OKF §6.1)",
	"footnote-unknown-source": "Footnote label does not match a sources[].id (OKF §5.1)",
	"broken-link": "Link to a page that does not exist yet (to-do)",
	"orphan": "No other concept links here",
	"no-outbound": "Concept links to no other concept",
	"not-in-index": "Not listed in its directory's index.md",
	"dir-no-index": "Directory has concepts but no index.md",
	"no-description": "No description (used by indexes, search and previews)",
	"no-sources": "No sources: provenance unknown",
	"required-key": "Project-required key is missing",
	"value-not-allowed": "Value outside the project's allowed values",
	"type-directory": "Type not allowed in this directory (profile)",
	"missing-section": "Section required for this type is missing (profile)",
	"stale-after-missing": "Profile requires stale_after for this type",
};

function ignored(path: string, ignore: string[]): boolean {
	return ignore.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || basename(path) === p));
}

function sourceIdMatches(label: string, ids: Set<string>): boolean {
	if (ids.has(label)) return true;
	for (const id of ids) if (label.startsWith(id + "-") || label.startsWith(id + ":")) return true;
	return false;
}

/** Values of the OKF §6.2 path fields: resource, sources[].resource, computation, executor/attester.resource, superseded_by. */
export function pathFieldValues(fm: Record<string, unknown>): string[] {
	const out: (string | undefined)[] = [asString(fm.resource), asString(fm.computation), asString(fm.superseded_by)];
	for (const s of asList(fm.sources)) if (isMapping(s)) out.push(asString(s.resource));
	for (const k of ["executor", "attester"]) {
		const v = fm[k];
		if (isMapping(v)) out.push(asString(v.resource));
	}
	return out.filter((x): x is string => !!x);
}

export function lintBundle(pages: PageRecord[], opts: LintOptions = {}): Finding[] {
	const now = opts.now ?? new Date();
	const ignore = opts.ignorePaths ?? [];
	const disabled = new Set(opts.disabled ?? []);
	const out: Finding[] = [];
	const add = (f: Finding) => {
		if (!disabled.has(f.code)) out.push(f);
	};

	const byPath = new Map(pages.map((p) => [p.path, p]));
	const dirs = new Set<string>();
	for (const p of pages) {
		let d = dirname(p.path);
		while (d) {
			dirs.add(d);
			d = dirname(d);
		}
	}
	const concepts = pages.filter((p) => p.kind === "concept");
	const inboundFromConcepts = new Map<string, number>();
	const listedInIndex = new Set<string>();

	const allowed = { ...(opts.allowedValues ?? {}) };
	if (opts.profile?.langs && !allowed.lang) allowed.lang = opts.profile.langs;

	// ---- per file -------------------------------------------------------
	for (const p of pages) {
		if (ignored(p.path, ignore)) continue;

		if (p.yamlError) {
			add({ path: p.path, line: 1, severity: "error", code: "yaml-invalid", message: p.yamlError });
			continue;
		}

		if (p.kind === "index" || p.kind === "log") {
			const isRootIndex = p.path === "index.md";
			if (p.hasFrontmatter && !isRootIndex)
				add({ path: p.path, line: 1, severity: "warning", code: "reserved-frontmatter", message: `${basename(p.path)} below the root should have no frontmatter` });
			if (isRootIndex && isAbsent(p.fm?.okf_version))
				add({ path: p.path, line: 1, severity: "info", code: "okf-version", message: "Root index.md has no okf_version" });
		}
		if (p.kind === "other") {
			add({ path: p.path, line: 1, severity: "warning", code: "no-type", message: p.hasFrontmatter ? "Frontmatter has no `type`" : "No frontmatter" });
		}

		// Links (all page kinds contribute to the graph; log.md does not rescue orphans).
		for (const l of p.links) {
			if (l.image) continue;
			const r = resolveTarget(l.target, p.path);
			if (r.kind !== "internal") continue;
			if (r.isDir) {
				const d = r.path.replace(/\/$/, "");
				if (d && !dirs.has(d)) add({ path: p.path, line: l.line, severity: "info", code: "broken-link", message: `Directory ${l.target} does not exist` });
				continue;
			}
			const target = byPath.get(r.path);
			if (!target) {
				if (r.path.endsWith(".md"))
					add({ path: p.path, line: l.line, severity: "info", code: "broken-link", message: `${l.target} does not exist yet` });
				continue;
			}
			if (p.kind === "concept" && target.path !== p.path) inboundFromConcepts.set(target.path, (inboundFromConcepts.get(target.path) ?? 0) + 1);
			if (p.kind === "index" && dirname(p.path) === dirname(target.path)) listedInIndex.add(target.path);
		}
		// OKF §6.4: path fields that resolve to in-bundle concepts are edges too.
		if (p.kind === "concept" && p.fm) {
			for (const v of pathFieldValues(p.fm)) {
				const r = resolveTarget(v, p.path);
				if (r.kind === "internal" && r.path !== p.path && byPath.has(r.path))
					inboundFromConcepts.set(r.path, (inboundFromConcepts.get(r.path) ?? 0) + 1);
			}
		}
		for (const w of p.wikilinks)
			add({ path: p.path, line: w.line, severity: "warning", code: "wikilink", message: `[[${w.target}]] is ignored by OKF consumers` });
	}

	// ---- per concept ----------------------------------------------------
	const conceptDirs = new Set<string>();
	for (const p of concepts) {
		if (ignored(p.path, ignore)) continue;
		const fm = p.fm ?? {};
		const at = (code: string, severity: Severity, message: string, line = 1) => add({ path: p.path, line, severity, code, message });

		// lifecycle
		if (p.status.effective === "unknown") at("status-unknown", "warning", `status: ${p.status.raw}`);
		if (!isAbsent(fm.superseded_by)) {
			if (p.status.effective !== "deprecated") at("superseded-not-deprecated", "warning", `status is ${p.status.effective}`);
			const sb = asString(fm.superseded_by);
			const r = sb ? resolveTarget(sb, p.path) : null;
			if (r?.kind === "internal" && !byPath.has(r.path)) at("superseded-missing", "warning", `${sb} does not exist`);
		} else if (p.status.effective === "deprecated") at("deprecated-no-successor", "info", "No superseded_by");

		// timestamps
		const tsChecks: [string, unknown][] = [["stale_after", fm.stale_after]];
		if (isMapping(fm.generated)) {
			tsChecks.push(["generated.at", fm.generated.at]);
			if (isAbsent(fm.generated.by)) at("generated-no-by", "warning", "generated has no `by`");
		}
		asList(fm.verified).forEach((e, i) => {
			if (isMapping(e)) tsChecks.push([`verified[${i}].at`, e.at]);
		});
		asList(fm.sources).forEach((s, i) => {
			if (isMapping(s)) {
				if (isAbsent(s.last_modified) === false) tsChecks.push([`sources[${i}].last_modified`, s.last_modified]);
				if (isAbsent(s.resource)) at("source-no-resource", "warning", `sources[${i}]${asString(s.id) ? ` (${asString(s.id)})` : ""} has no resource`);
			}
		});
		for (const [name, v] of tsChecks) {
			if (isAbsent(v)) continue;
			const ts = parseTimestamp(v);
			if (!ts.ok) at("timestamp-invalid", "error", `${name}: ${String(v)} (${ts.reason === "no-offset" ? "date-time without offset" : "not a timestamp"})`);
		}

		// trust & freshness
		if (p.trust.ignored > 0) at("verified-incomplete", "warning", `${p.trust.ignored} verification event(s) ignored`);
		if (p.trust.outdated) at("review-outdated", "info", "All verifications predate generated.at");
		const fresh = freshnessOf(fm, now);
		if (fresh.state === "stale") at("stale", "warning", `stale since ${fresh.staleAfter?.toISOString().slice(0, 10)}`);
		if (fresh.state === "malformed") at("stale-malformed", "error", `stale_after: ${String(fm.stale_after)}`);

		// citations
		const ids = new Set(asList(fm.sources).filter(isMapping).map((s) => asString(s.id)).filter((x): x is string => !!x));
		const reported = new Set<string>();
		for (const f of p.footnotes) {
			if (reported.has(f.label) || sourceIdMatches(f.label, ids)) continue;
			reported.add(f.label);
			at("footnote-unknown-source", "warning", `[^${f.label}] matches no sources[].id`, f.line);
		}

		// graph hygiene
		if (!inboundFromConcepts.get(p.path)) at("orphan", "warning", "No inbound links from other concepts");
		const outbound = p.links.some((l) => {
			const r = resolveTarget(l.target, p.path);
			return r.kind === "internal" && r.path !== p.path && byPath.get(r.path)?.kind === "concept";
		});
		if (!outbound) at("no-outbound", "info", "No links to other concepts");
		if (!p.description) at("no-description", "info", "No description");
		if (asList(fm.sources).length === 0 && !(opts.profile?.noSources ?? []).includes(p.type ?? ""))
			at("no-sources", "info", "No sources");

		const dir = dirname(p.path);
		conceptDirs.add(dir);
		if (opts.checkIndexListing && byPath.has(dir ? `${dir}/index.md` : "index.md") && !listedInIndex.has(p.path))
			at("not-in-index", "info", `Not listed in ${dir ? dir + "/" : ""}index.md`);

		// project rules
		for (const k of opts.requiredKeys ?? []) if (isAbsent(fm[k])) at("required-key", "error", `${k} is missing`);
		for (const [k, vals] of Object.entries(allowed)) {
			for (const v of asList(fm[k])) {
				const s = asString(v);
				if (s !== undefined && !vals.includes(s)) at("value-not-allowed", "warning", `${k}: ${s} (allowed: ${vals.join(", ")})`);
			}
		}

		// profile
		const prof = opts.profile;
		if (prof && p.type) {
			const top = p.path.includes("/") ? p.path.split("/")[0] : "";
			const allowedTypes = top ? prof.directories?.[top] : prof.rootTypes;
			if (allowedTypes && !allowedTypes.includes(p.type))
				at("type-directory", "warning", `type ${p.type} not allowed in ${top ? top + "/" : "the root"} (${allowedTypes.join(", ")})`);
			const sections = prof.sections?.[p.type];
			if (sections) {
				const have = new Set(p.headings.map((h) => h.text.trim().toLowerCase()));
				const missing = sections.filter((s) => !have.has(s.toLowerCase()));
				if (missing.length) at("missing-section", "warning", `Missing section(s): ${missing.join(", ")}`, p.bodyLine);
			}
			const months = prof.staleAfterMonths?.[p.type];
			if (months !== undefined && isAbsent(fm.stale_after)) {
				const hint = p.trust.generatedAt ? ` (suggested: ${addMonthsDate(p.trust.generatedAt, months)})` : "";
				at("stale-after-missing", "warning", `${p.type} pages need stale_after = generated.at + ${months} months${hint}`);
			}
		}
	}

	if (opts.checkIndexListing) {
		for (const d of conceptDirs) {
			const idx = d ? `${d}/index.md` : "index.md";
			if (!byPath.has(idx) && !ignored(idx, ignore))
				add({ path: idx, severity: "info", code: "dir-no-index", message: `${d || "Bundle root"} has concepts but no index.md` });
		}
	}

	const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
	return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0));
}

/** Markdown report, suitable for pasting to the LLM agent or saving as a note. */
export function formatReport(findings: Finding[], title = "Wiki lint report"): string {
	const counts = { error: 0, warning: 0, info: 0 };
	for (const f of findings) counts[f.severity]++;
	const lines = [`# ${title}`, "", `${counts.error} errors · ${counts.warning} warnings · ${counts.info} infos`, ""];
	let current = "";
	for (const f of [...findings].sort((a, b) => a.path.localeCompare(b.path))) {
		if (f.path !== current) {
			current = f.path;
			lines.push("", `## /${f.path}`);
		}
		lines.push(`- **${f.severity}** \`${f.code}\`${f.line ? ` (line ${f.line})` : ""}: ${f.message}`);
	}
	return lines.join("\n") + "\n";
}

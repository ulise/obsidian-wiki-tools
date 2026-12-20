/**
 * Parse one Markdown file of a bundle into a PageRecord: frontmatter (YAML 1.2
 * core schema, as OKF §4.0 requires), body links, wikilinks, footnote labels
 * and headings. Pure: no Obsidian API.
 */
import { parse as parseYaml } from "yaml";
import {
	asList,
	asString,
	facetValues,
	freshnessOf,
	Frontmatter,
	FreshnessInfo,
	isMapping,
	statusOf,
	StatusInfo,
	trustOf,
	TrustInfo,
} from "./model";
import { basename } from "./paths";

export type PageKind = "concept" | "index" | "log" | "other";

export interface BodyLink {
	target: string;
	text: string;
	line: number;
	image: boolean;
}

export interface Heading {
	level: number;
	text: string;
	line: number;
}

export interface PageRecord {
	/** Path relative to the bundle root, e.g. "concepts/rto.md". */
	path: string;
	kind: PageKind;
	hasFrontmatter: boolean;
	/** Parsed frontmatter mapping, or null if missing or invalid. */
	fm: Frontmatter | null;
	yamlError?: string;
	/** 1-based line where the body starts. */
	bodyLine: number;
	title: string;
	type?: string;
	description?: string;
	tags: string[];
	status: StatusInfo;
	trust: TrustInfo;
	freshness: FreshnessInfo;
	links: BodyLink[];
	wikilinks: { target: string; line: number }[];
	footnotes: { label: string; line: number }[];
	headings: Heading[];
}

export const RESERVED = ["index.md", "log.md"];

export function splitFrontmatter(text: string): { yaml: string | null; bodyStart: number; lines: string[] } {
	const lines = text.split(/\r?\n/);
	if (lines[0] !== "---") return { yaml: null, bodyStart: 0, lines };
	for (let i = 1; i < lines.length; i++) {
		if (lines[i] === "---") return { yaml: lines.slice(1, i).join("\n"), bodyStart: i + 1, lines };
	}
	return { yaml: null, bodyStart: 0, lines };
}

const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;
const LINK_RE = /(!?)\[((?:[^[\]]|\[[^[\]]*\])*)\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
const REF_DEF_RE = /^\s{0,3}\[([^\]^][^\]]*)\]:\s*(<[^>]*>|\S+)/;
const WIKILINK_RE = /!?\[\[([^\]]+)\]\]/g;
const FOOTNOTE_RE = /\[\^([^\]\s]+)\]/g;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

function stripInlineCode(line: string): string {
	return line.replace(/(`+)[^`]*?\1/g, (m) => " ".repeat(m.length));
}

export function parseBody(lines: string[], startIndex: number) {
	const links: BodyLink[] = [];
	const wikilinks: { target: string; line: number }[] = [];
	const footnotes: { label: string; line: number }[] = [];
	const headings: Heading[] = [];
	let fence: string | null = null;

	for (let i = startIndex; i < lines.length; i++) {
		const raw = lines[i];
		const lineNo = i + 1;
		const f = FENCE_RE.exec(raw);
		if (fence) {
			if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
			continue;
		}
		if (f) {
			fence = f[1];
			continue;
		}
		const line = stripInlineCode(raw);

		const h = HEADING_RE.exec(line);
		if (h) headings.push({ level: h[1].length, text: h[2], line: lineNo });

		const def = REF_DEF_RE.exec(line);
		if (def) links.push({ target: def[2], text: def[1], line: lineNo, image: false });

		for (const m of line.matchAll(WIKILINK_RE)) wikilinks.push({ target: m[1], line: lineNo });
		for (const m of line.matchAll(LINK_RE)) {
			if (m[2].startsWith("^")) continue;
			links.push({ target: m[3], text: m[2], line: lineNo, image: m[1] === "!" });
		}
		for (const m of line.matchAll(FOOTNOTE_RE)) footnotes.push({ label: m[1], line: lineNo });
	}
	return { links, wikilinks, footnotes, headings };
}

export function parsePage(path: string, text: string, now: Date = new Date()): PageRecord {
	const { yaml, bodyStart, lines } = splitFrontmatter(text);
	let fm: Frontmatter | null = null;
	let yamlError: string | undefined;
	if (yaml !== null) {
		try {
			const v: unknown = parseYaml(yaml, { uniqueKeys: true, version: "1.2", schema: "core" });
			if (v === null || v === undefined) fm = {};
			else if (isMapping(v)) fm = v;
			else yamlError = "frontmatter is not a YAML mapping";
		} catch (e) {
			yamlError = e instanceof Error ? e.message.split("\n")[0] : String(e);
		}
	}

	const name = basename(path);
	const type = fm ? asString(fm.type) : undefined;
	let kind: PageKind = "other";
	if (RESERVED.includes(name)) kind = name === "index.md" ? "index" : "log";
	else if (type) kind = "concept";

	const f = fm ?? {};
	const body = parseBody(lines, bodyStart);
	return {
		path,
		kind,
		hasFrontmatter: yaml !== null,
		fm,
		yamlError,
		bodyLine: bodyStart + 1,
		title: asString(f.title) ?? name.replace(/\.md$/, ""),
		type,
		description: asString(f.description),
		tags: asList(f.tags).map((t) => asString(t)).filter((t): t is string => !!t),
		status: statusOf(f),
		trust: trustOf(f),
		freshness: freshnessOf(f, now),
		...body,
	};
}

export { facetValues };

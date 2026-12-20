/**
 * Minimal, line-based frontmatter edits.
 *
 * OKF §4.0: "Producers that modify a file SHOULD NOT re-serialize values they
 * did not change" and §4.1: unknown keys MUST be kept. So we never parse and
 * re-dump the whole YAML block. We locate one top-level key's lines and
 * replace only those, leaving every other byte of the file untouched.
 */
import { parse as parseYaml } from "yaml";

/** Canonical key order used to place a key that does not exist yet. */
export const DEFAULT_KEY_ORDER = [
	"okf_version",
	"type",
	"title",
	"description",
	"resource",
	"tags",
	"lang",
	"classification",
	"status",
	"superseded_by",
	"stale_after",
	"generated",
	"verified",
	"usage_window",
	"sources",
];

interface Located {
	lines: string[];
	eol: string;
	/** Index of the first YAML line (after the opening ---). */
	start: number;
	/** Index of the closing --- line. */
	end: number;
}

interface KeyRange {
	key: string;
	from: number;
	/** Exclusive. */
	to: number;
}

const KEY_RE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#\-"'][^:#]*?|-[^\s:#][^:#]*?)\s*:(?:\s|$)/;

function locate(text: string): Located | null {
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split(/\r?\n/);
	if (lines[0] !== "---") return null;
	for (let i = 1; i < lines.length; i++) if (lines[i] === "---") return { lines, eol, start: 1, end: i };
	return null;
}

function unquoteKey(k: string): string {
	if (k.startsWith('"')) return JSON.parse(k) as string;
	if (k.startsWith("'")) return k.slice(1, -1).replace(/''/g, "'");
	return k.trim();
}

function isContinuation(line: string): boolean {
	return line === "" || /^\s/.test(line) || line === "-" || line.startsWith("- ");
}

/** All top-level keys of the frontmatter with their line ranges. */
function keyRanges(loc: Located): KeyRange[] {
	const out: KeyRange[] = [];
	for (let i = loc.start; i < loc.end; i++) {
		const m = KEY_RE.exec(loc.lines[i]);
		if (!m) continue;
		let to = i + 1;
		while (to < loc.end && isContinuation(loc.lines[to])) to++;
		while (to - 1 > i && loc.lines[to - 1].trim() === "") to--;
		out.push({ key: unquoteKey(m[1]), from: i, to });
		i = to - 1;
	}
	return out;
}

function join(loc: Located): string {
	return loc.lines.join(loc.eol);
}

function splice(loc: Located, from: number, to: number, repl: string[]): string {
	loc.lines.splice(from, to - from, ...repl);
	return join(loc);
}

function insertIndex(loc: Located, ranges: KeyRange[], key: string, order: string[]): number {
	const idx = order.indexOf(key);
	if (idx >= 0) {
		let after: KeyRange | undefined;
		for (const r of ranges) {
			const o = order.indexOf(r.key);
			if (o >= 0 && o < idx && (!after || o >= order.indexOf(after.key))) after = r;
		}
		if (after) return after.to;
		const before = ranges.find((r) => {
			const o = order.indexOf(r.key);
			return o > idx;
		});
		if (before) return before.from;
	}
	// After the last key, before trailing blank lines / the closing ---.
	return ranges.length ? ranges[ranges.length - 1].to : loc.end;
}

function withFrontmatter(text: string, keyLines: string[]): string {
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	return ["---", ...keyLines, "---", ""].join(eol) + text;
}

// ---------------------------------------------------------------- scalars

const RESERVED_WORDS = /^(true|false|null|~|yes|no|on|off|y|n)$/i;
const NUMBER_LIKE = /^[-+]?(\d[\d_]*(\.\d*)?|\.\d+)([eE][-+]?\d+)?$|^0x[0-9a-f]+$|^0o[0-7]+$|^[-+]?\.(inf|nan)$/i;

/** Format a string as a YAML scalar: plain when that is unambiguous, otherwise double-quoted. */
export function formatScalar(v: string | number | boolean, flow = false): string {
	if (typeof v !== "string") return String(v);
	const plainOk =
		v !== "" &&
		v.trim() === v &&
		!/[\n\r\t]/.test(v) &&
		!/^[-?:,[\]{}#&*!|>'"%@`]/.test(v) &&
		!/: |\s#|:$/.test(v) &&
		!(flow && /[,[\]{}]/.test(v)) &&
		!RESERVED_WORDS.test(v) &&
		!NUMBER_LIKE.test(v);
	return plainOk ? v : JSON.stringify(v);
}

/** Serialize a value in YAML flow style, e.g. `{ by: human:alice, at: 2026-12-16T10:00:00Z }`. */
export function toFlow(v: unknown): string {
	if (Array.isArray(v)) return `[${v.map(toFlow).join(", ")}]`;
	if (v instanceof Date) return formatScalar(v.toISOString(), true);
	if (v && typeof v === "object") {
		const parts = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${formatScalar(k, true)}: ${toFlow(x)}`);
		return `{ ${parts.join(", ")} }`;
	}
	if (v === null || v === undefined) return "null";
	return formatScalar(v as string | number | boolean, true);
}

// ---------------------------------------------------------------- edits

/** Read the current value of a top-level key (parsing only that key's lines). */
export function readKey(text: string, key: string): unknown {
	const loc = locate(text);
	if (!loc) return undefined;
	const r = keyRanges(loc).find((x) => x.key === key);
	if (!r) return undefined;
	try {
		const obj: unknown = parseYaml(loc.lines.slice(r.from, r.to).join("\n"), { version: "1.2", schema: "core" });
		return obj && typeof obj === "object" ? (obj as Record<string, unknown>)[key] : undefined;
	} catch {
		return undefined;
	}
}

/** Set a top-level key to a scalar. Keeps a trailing `# comment` of a single-line value. */
export function setScalar(text: string, key: string, value: string, order = DEFAULT_KEY_ORDER): string {
	const line = `${formatScalar(key)}: ${formatScalar(value)}`;
	const loc = locate(text);
	if (!loc) return withFrontmatter(text, [line]);
	const ranges = keyRanges(loc);
	const r = ranges.find((x) => x.key === key);
	if (!r) {
		const at = insertIndex(loc, ranges, key, order);
		return splice(loc, at, at, [line]);
	}
	if (r.to - r.from === 1) {
		const m = /^(.*?:[ \t]*)([^'"[{#\s][^#]*?|'[^']*'|"(?:[^"\\]|\\.)*")?(\s+#.*)$/.exec(loc.lines[r.from]);
		if (m) return splice(loc, r.from, r.to, [`${line}${m[3]}`]);
	}
	return splice(loc, r.from, r.to, [line]);
}

/** Remove a top-level key and its value lines. No-op when absent. */
export function removeKey(text: string, key: string): string {
	const loc = locate(text);
	if (!loc) return text;
	const r = keyRanges(loc).find((x) => x.key === key);
	if (!r) return text;
	return splice(loc, r.from, r.to, []);
}

/**
 * Append one item to a top-level list key (e.g. `verified`).
 * - absent → `key:` + `  - item`
 * - block sequence → one new `- item` line, same indentation as the existing items
 * - flow sequence, bare mapping (OKF: a one-item list) or scalar → rewritten as a
 *   block sequence; only this key is re-serialized, because only this key changes.
 */
export function appendListItem(text: string, key: string, item: unknown, order = DEFAULT_KEY_ORDER): string {
	const itemText = toFlow(item);
	const loc = locate(text);
	if (!loc) return withFrontmatter(text, [`${key}:`, `  - ${itemText}`]);
	const ranges = keyRanges(loc);
	const r = ranges.find((x) => x.key === key);
	if (!r) {
		const at = insertIndex(loc, ranges, key, order);
		return splice(loc, at, at, [`${key}:`, `  - ${itemText}`]);
	}

	const headerOnly = /:\s*(#.*)?$/.test(loc.lines[r.from]);
	if (headerOnly) {
		for (let i = r.from + 1; i < r.to; i++) {
			const m = /^(\s*)-(\s|$)/.exec(loc.lines[i]);
			if (m) return splice(loc, r.to, r.to, [`${m[1]}- ${itemText}`]);
		}
	}

	const existing = readKey(text, key);
	const items: unknown[] = existing === undefined || existing === null || existing === "" ? [] : Array.isArray(existing) ? (existing as unknown[]) : [existing];
	return splice(loc, r.from, r.to, [`${key}:`, ...[...items, item].map((x) => `  - ${toFlow(x)}`)]);
}

/** Top-level keys in document order (useful for tests and diagnostics). */
export function listKeys(text: string): string[] {
	const loc = locate(text);
	return loc ? keyRanges(loc).map((r) => r.key) : [];
}

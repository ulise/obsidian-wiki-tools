/**
 * Page actions: named, configurable sequences of frontmatter edits plus an
 * optional log.md entry. Pure part (definitions, templates, applying ops to
 * text); the Obsidian runner lives in src/wiki/run-action.ts.
 *
 * Templates in values:
 *   {{actor}}            settings.actor, e.g. human:alice
 *   {{now}}              current instant, 2026-12-16T10:00:00Z
 *   {{today}}            local date, 2026-12-16
 *   {{prompt:Label}}     ask once for free text
 *   {{date:Label}}       ask once for a date (YYYY-MM-DD)
 *   {{page:Label}}       pick a concept once; gives its bundle path (/x/y.md)
 *   {{profileStaleAfter}} generated.at + months from the profile for the page's type
 *   {{title}} {{path}}   of the page being edited
 * An op whose value renders empty is skipped (so optional prompts work).
 * Log text additionally knows {{links}} (Markdown links to all edited pages) and {{count}}.
 */
import { appendListItem, removeKey, setScalar } from "./frontmatter-edit";

export type ActionOp =
	| { op: "set"; key: string; value: string }
	| { op: "remove"; key: string }
	| { op: "append"; key: string; item: Record<string, string> };

export interface ActionDef {
	id: string;
	name: string;
	icon?: string;
	/** Only offer the action when the page's effective status is one of these. */
	when?: { status?: string[] };
	ops: ActionOp[];
	log?: { verb: string; text: string };
	/** Ask for confirmation even for a single page. */
	confirm?: boolean;
}

export const DEFAULT_ACTIONS: ActionDef[] = [
	{
		id: "review-stable",
		name: "Review: mark stable",
		icon: "badge-check",
		when: { status: ["draft", "stable", "unknown"] },
		ops: [
			{ op: "set", key: "status", value: "stable" },
			{ op: "append", key: "verified", item: { by: "{{actor}}", at: "{{now}}" } },
		],
		log: { verb: "Review", text: "{{links}} reviewed by `{{actor}}`: `status: stable`, `verified` added." },
	},
	{
		id: "verify",
		name: "Verify (keep status)",
		icon: "check",
		ops: [{ op: "append", key: "verified", item: { by: "{{actor}}", at: "{{now}}" } }],
		log: { verb: "Review", text: "{{links}} verified by `{{actor}}`." },
	},
	{
		id: "set-draft",
		name: "Set back to draft",
		icon: "pencil",
		when: { status: ["stable", "deprecated", "unknown"] },
		ops: [{ op: "set", key: "status", value: "draft" }],
		log: { verb: "Update", text: "{{links}} set back to `status: draft`." },
	},
	{
		id: "deprecate",
		name: "Deprecate…",
		icon: "archive",
		when: { status: ["draft", "stable", "unknown"] },
		confirm: true,
		ops: [
			{ op: "set", key: "status", value: "deprecated" },
			{ op: "set", key: "superseded_by", value: "{{page:Superseded by (optional)}}" },
		],
		log: { verb: "Deprecation", text: "{{links}} deprecated{{page:Superseded by (optional)| in favour of }}." },
	},
	{
		id: "stale-after",
		name: "Set review date (stale_after)…",
		icon: "calendar-clock",
		ops: [{ op: "set", key: "stale_after", value: "{{date:Review again on}}" }],
		log: { verb: "Update", text: "{{links}}: `stale_after: {{date:Review again on}}`." },
	},
	{
		id: "stale-after-profile",
		name: "Set stale_after from profile",
		icon: "calendar-check",
		ops: [{ op: "set", key: "stale_after", value: "{{profileStaleAfter}}" }],
	},
	{
		id: "clear-stale-after",
		name: "Clear stale_after",
		icon: "calendar-x",
		ops: [{ op: "remove", key: "stale_after" }],
	},
];

export interface Placeholder {
	kind: "prompt" | "date" | "page";
	label: string;
}

/** `{{kind:Label}}` or `{{kind:Label|prefix}}` (prefix rendered only when the value is non-empty). */
const PLACEHOLDER_RE = /\{\{(prompt|date|page):([^}|]*)(?:\|([^}]*))?\}\}/g;
const SIMPLE_RE = /\{\{(\w+)\}\}/g;

export function placeholdersOf(action: ActionDef): Placeholder[] {
	const texts: string[] = [];
	for (const op of action.ops) {
		if (op.op === "set") texts.push(op.value);
		if (op.op === "append") texts.push(...Object.values(op.item));
	}
	if (action.log) texts.push(action.log.text);
	const seen = new Map<string, Placeholder>();
	for (const t of texts)
		for (const m of t.matchAll(PLACEHOLDER_RE)) {
			const key = `${m[1]}:${m[2]}`;
			if (!seen.has(key)) seen.set(key, { kind: m[1] as Placeholder["kind"], label: m[2] });
		}
	return [...seen.values()];
}

export interface TemplateContext {
	/** Answers keyed "kind:Label". */
	answers: Record<string, string>;
	vars: Record<string, string | undefined>;
}

export function render(template: string, ctx: TemplateContext): string {
	return template
		.replace(PLACEHOLDER_RE, (_m, kind: string, label: string, prefix?: string) => {
			const v = ctx.answers[`${kind}:${label}`] ?? "";
			return v && prefix !== undefined ? prefix + v : v;
		})
		.replace(SIMPLE_RE, (m, name: string) => ctx.vars[name] ?? (name in ctx.vars ? "" : m));
}

export interface ApplyResult {
	text: string;
	applied: number;
	skipped: string[];
}

export function applyOps(text: string, ops: ActionOp[], ctx: TemplateContext): ApplyResult {
	let out = text;
	let applied = 0;
	const skipped: string[] = [];
	for (const op of ops) {
		if (op.op === "remove") {
			out = removeKey(out, op.key);
			applied++;
		} else if (op.op === "set") {
			const v = render(op.value, ctx).trim();
			if (!v || /\{\{/.test(v)) {
				skipped.push(op.key);
				continue;
			}
			out = setScalar(out, op.key, v);
			applied++;
		} else if (op.op === "append") {
			const item: Record<string, string> = {};
			let ok = true;
			for (const [k, t] of Object.entries(op.item)) {
				const v = render(t, ctx).trim();
				if (!v || /\{\{/.test(v)) ok = false;
				item[k] = v;
			}
			if (!ok) {
				skipped.push(op.key);
				continue;
			}
			out = appendListItem(out, op.key, item);
			applied++;
		}
	}
	return { text: out, applied, skipped };
}

/** Validate user-edited action JSON; returns an error message or null. */
export function validateActions(v: unknown): string | null {
	if (!Array.isArray(v)) return "Actions must be a JSON array";
	const ids = new Set<string>();
	for (const [i, a] of v.entries()) {
		if (!a || typeof a !== "object") return `#${i}: not an object`;
		const d = a as Partial<ActionDef>;
		if (!d.id || !/^[a-z0-9-]+$/.test(d.id)) return `#${i}: id must match [a-z0-9-]+`;
		if (ids.has(d.id)) return `#${i}: duplicate id ${d.id}`;
		ids.add(d.id);
		if (!d.name) return `${d.id}: name is missing`;
		if (!Array.isArray(d.ops)) return `${d.id}: ops must be an array`;
		for (const op of d.ops) {
			if (!op || !["set", "remove", "append"].includes(op.op)) return `${d.id}: unknown op ${JSON.stringify(op)}`;
			if (!op.key) return `${d.id}: op without key`;
			if (op.op === "set" && typeof op.value !== "string") return `${d.id}: set ${op.key} needs a string value`;
			if (op.op === "append" && (typeof op.item !== "object" || !op.item)) return `${d.id}: append ${op.key} needs an item object`;
		}
		if (d.log && (!d.log.verb || typeof d.log.text !== "string")) return `${d.id}: log needs verb and text`;
	}
	return null;
}

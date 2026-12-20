/**
 * Derived OKF semantics of a concept's frontmatter: lifecycle status (§5.4),
 * trust tier (§5.2, §5.3) and freshness (§5.5). Pure functions.
 */
import { isAbsent, parseTimestamp } from "./time";

export type Frontmatter = Record<string, unknown>;

export const STATUS_VOCABULARY = ["draft", "stable", "deprecated"] as const;
export type EffectiveStatus = (typeof STATUS_VOCABULARY)[number] | "unknown";

export interface StatusInfo {
	/** The raw value as written, if any. */
	raw?: string;
	/** Absent means stable (§5.4); a value outside the vocabulary is "unknown", which is NOT stable. */
	effective: EffectiveStatus;
	implicit: boolean;
}

export type TrustTier = "unverified" | "machine-confirmed" | "human-reviewed";
export const TRUST_TIERS: TrustTier[] = ["unverified", "machine-confirmed", "human-reviewed"];

export interface VerificationEvent {
	by: string;
	at: Date;
	current: boolean;
}

export interface TrustInfo {
	tier: TrustTier;
	events: VerificationEvent[];
	/** Events that lack `by` or a valid `at` and are therefore ignored. */
	ignored: number;
	/** There were valid events, but all of them predate `generated.at`. */
	outdated: boolean;
	generatedAt?: Date;
	generatedBy?: string;
}

export type FreshnessState = "none" | "fresh" | "stale" | "malformed";
export interface FreshnessInfo {
	state: FreshnessState;
	staleAfter?: Date;
}

/** OKF §11.2: list fields accept a single item as a one-item list. */
export function asList(v: unknown): unknown[] {
	if (isAbsent(v)) return [];
	return Array.isArray(v) ? v.filter((x) => !isAbsent(x)) : [v];
}

export function isMapping(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

export function asString(v: unknown): string | undefined {
	if (isAbsent(v)) return undefined;
	if (typeof v === "string") return v.trim();
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	if (v instanceof Date) return v.toISOString();
	return undefined;
}

export function isHumanActor(actor: string): boolean {
	return actor.startsWith("human:");
}

export function statusOf(fm: Frontmatter): StatusInfo {
	const raw = asString(fm.status);
	if (raw === undefined) return { effective: "stable", implicit: true };
	const known = (STATUS_VOCABULARY as readonly string[]).includes(raw);
	return { raw, effective: known ? (raw as EffectiveStatus) : "unknown", implicit: false };
}

export function trustOf(fm: Frontmatter): TrustInfo {
	let generatedAt: Date | undefined;
	let generatedBy: string | undefined;
	if (isMapping(fm.generated)) {
		generatedBy = asString(fm.generated.by);
		const ts = parseTimestamp(fm.generated.at);
		if (ts.ok) generatedAt = ts.date;
	}

	const events: VerificationEvent[] = [];
	let ignored = 0;
	for (const e of asList(fm.verified)) {
		if (!isMapping(e)) {
			ignored++;
			continue;
		}
		const by = asString(e.by);
		const ts = parseTimestamp(e.at);
		if (!by || !ts.ok) {
			ignored++;
			continue;
		}
		events.push({ by, at: ts.date, current: !generatedAt || ts.date.getTime() >= generatedAt.getTime() });
	}

	const current = events.filter((e) => e.current);
	let tier: TrustTier = "unverified";
	if (current.some((e) => isHumanActor(e.by))) tier = "human-reviewed";
	else if (current.length > 0) tier = "machine-confirmed";

	return { tier, events, ignored, outdated: events.length > 0 && current.length === 0, generatedAt, generatedBy };
}

export function freshnessOf(fm: Frontmatter, now: Date = new Date()): FreshnessInfo {
	if (isAbsent(fm.stale_after)) return { state: "none" };
	const ts = parseTimestamp(fm.stale_after);
	// §5.5: an unparseable value MUST NOT be treated as fresh.
	if (!ts.ok) return { state: "malformed" };
	return { state: now.getTime() >= ts.date.getTime() ? "stale" : "fresh", staleAfter: ts.date };
}

/**
 * Values of a frontmatter key as strings, for faceting and filtering.
 * Lists are flattened; absent values give []. `status` uses the effective status.
 */
export function facetValues(fm: Frontmatter | null, key: string): string[] {
	if (!fm) return [];
	if (key === "status") return [statusOf(fm).effective];
	const out: string[] = [];
	for (const item of asList(fm[key])) {
		const s = asString(item);
		if (s !== undefined) out.push(s);
		else if (isMapping(item)) out.push(JSON.stringify(item));
	}
	return out;
}

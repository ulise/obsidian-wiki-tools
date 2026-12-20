/**
 * OKF §5.0 timestamps: an RFC 3339 date-time WITH offset, or a date only
 * (start of that day in UTC). A date-time without an offset is invalid.
 */

export type TimestampResult =
	| { ok: true; date: Date; dateOnly: boolean }
	| { ok: false; reason: "missing" | "invalid" | "no-offset" };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE =
	/^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-]\d{2}:\d{2})?$/;

export function isAbsent(v: unknown): boolean {
	return (
		v === undefined ||
		v === null ||
		(typeof v === "string" && v.trim() === "") ||
		(Array.isArray(v) && v.length === 0)
	);
}

function validYmd(y: number, m: number, d: number): boolean {
	const t = new Date(Date.UTC(y, m - 1, d));
	return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function parseTimestamp(v: unknown): TimestampResult {
	if (isAbsent(v)) return { ok: false, reason: "missing" };
	if (v instanceof Date) {
		return isNaN(v.getTime()) ? { ok: false, reason: "invalid" } : { ok: true, date: v, dateOnly: false };
	}
	if (typeof v !== "string") return { ok: false, reason: "invalid" };
	const s = v.trim();

	const d = DATE_RE.exec(s);
	if (d) {
		const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
		if (!validYmd(y, m, day)) return { ok: false, reason: "invalid" };
		return { ok: true, date: new Date(Date.UTC(y, m - 1, day)), dateOnly: true };
	}

	const dt = DATETIME_RE.exec(s);
	if (!dt) return { ok: false, reason: "invalid" };
	if (!dt[8]) return { ok: false, reason: "no-offset" };
	if (!validYmd(Number(dt[1]), Number(dt[2]), Number(dt[3]))) return { ok: false, reason: "invalid" };
	const date = new Date(s.replace(" ", "T"));
	if (isNaN(date.getTime())) return { ok: false, reason: "invalid" };
	return { ok: true, date, dateOnly: false };
}

/** Current instant as `2026-12-16T10:00:00Z` (no milliseconds). */
export function nowTimestamp(now: Date = new Date()): string {
	return now.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Local calendar date as `YYYY-MM-DD` (used for log headings). */
export function localDate(now: Date = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** UTC date `YYYY-MM-DD` of `date` plus `months` calendar months. */
export function addMonthsDate(date: Date, months: number): string {
	const t = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()));
	return t.toISOString().slice(0, 10);
}

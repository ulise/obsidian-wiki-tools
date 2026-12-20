/**
 * OKF §9 log files: a top heading, then one `## YYYY-MM-DD` heading per date,
 * newest first, each with a bullet list of entries such as
 * `* **Update**: prose with [links](/x.md)`.
 * (Karpathy's `## [date] verb | title` style can be produced by changing the
 * entry template; the date-section layout stays OKF.)
 */

export const LOG_VERBS = ["Ingest", "Creation", "Update", "Query", "Lint", "Deprecation", "Review", "Initialization"];

const DATE_HEADING_RE = /^## (\d{4}-\d{2}-\d{2})\s*$/;

export function formatLogBullet(verb: string, text: string): string {
	return `* **${verb}**: ${text}`;
}

/** Insert `bullet` under the `## date` section, creating the section (and file) as needed. */
export function appendLogEntry(text: string | null, date: string, bullet: string, title = "# Update Log"): string {
	if (text === null || text.trim() === "") return `${title}\n\n## ${date}\n${bullet}\n`;
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split(/\r?\n/);

	for (let i = 0; i < lines.length; i++) {
		const m = DATE_HEADING_RE.exec(lines[i]);
		if (!m) continue;
		if (m[1] === date) {
			// Newest entry first within the day, directly under the heading.
			let at = i + 1;
			while (at < lines.length && lines[at].trim() === "") at++;
			if (at >= lines.length || /^#/.test(lines[at])) at = i + 1;
			lines.splice(at, 0, bullet);
			return lines.join(eol);
		}
		if (m[1] < date) {
			lines.splice(i, 0, `## ${date}`, bullet, "");
			return lines.join(eol);
		}
	}

	// No older section found: append a new section at the end.
	while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
	const hasTitle = lines.some((l) => /^# /.test(l));
	if (!hasTitle) lines.unshift(title, "");
	lines.push("", `## ${date}`, bullet, "");
	return lines.join(eol);
}

export interface LogEntry {
	date: string;
	verb?: string;
	text: string;
}

/** Parse entries (for a future "recent activity" view). */
export function parseLog(text: string): LogEntry[] {
	const out: LogEntry[] = [];
	let date = "";
	for (const line of text.split(/\r?\n/)) {
		const h = DATE_HEADING_RE.exec(line);
		if (h) {
			date = h[1];
			continue;
		}
		const b = /^[*-] (?:\*\*([^*]+)\*\*:?\s*)?(.*)$/.exec(line);
		if (b && date) out.push({ date, verb: b[1], text: b[2] });
	}
	return out;
}

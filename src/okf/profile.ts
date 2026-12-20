/**
 * Optional project vocabulary on top of OKF ("wiki profile"), e.g.
 * a project's wiki-profile.yaml. OKF itself has no type
 * registry; a profile lets lint check project rules:
 *   langs, directories → allowed types, root_types, sections per type,
 *   stale_after months per type, no_sources types.
 */
import { parse as parseYaml } from "yaml";

export interface WikiProfile {
	name?: string;
	langs?: string[];
	directories?: Record<string, string[]>;
	rootTypes?: string[];
	sections?: Record<string, string[]>;
	staleAfterMonths?: Record<string, number>;
	noSources?: string[];
}

function strList(v: unknown): string[] | undefined {
	if (!Array.isArray(v)) return undefined;
	return v.map(String);
}

function strListMap(v: unknown): Record<string, string[]> | undefined {
	if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
	const out: Record<string, string[]> = {};
	for (const [k, x] of Object.entries(v)) out[k] = strList(x) ?? [String(x)];
	return out;
}

export function parseProfile(text: string): WikiProfile {
	const raw = parseYaml(text) as Record<string, unknown> | null;
	if (!raw || typeof raw !== "object") throw new Error("profile is not a YAML mapping");
	const stale: Record<string, number> = {};
	if (raw.stale_after && typeof raw.stale_after === "object") {
		for (const [k, v] of Object.entries(raw.stale_after)) if (typeof v === "number") stale[k] = v;
	}
	return {
		name: typeof raw.profile === "string" ? raw.profile : undefined,
		langs: strList(raw.langs),
		directories: strListMap(raw.directories),
		rootTypes: strList(raw.root_types),
		sections: strListMap(raw.sections),
		staleAfterMonths: Object.keys(stale).length ? stale : undefined,
		noSources: strList(raw.no_sources),
	};
}

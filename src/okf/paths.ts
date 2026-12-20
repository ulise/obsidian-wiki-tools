/**
 * OKF §6 link and path resolution. Bundle paths are POSIX paths relative to
 * the bundle root, without a leading slash (e.g. "concepts/rto.md").
 */

export type Resolved =
	| { kind: "external"; url: string }
	| { kind: "outside" }
	| { kind: "self"; fragment?: string }
	| { kind: "internal"; path: string; isDir: boolean; fragment?: string };

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function dirname(p: string): string {
	const i = p.lastIndexOf("/");
	return i < 0 ? "" : p.slice(0, i);
}

export function basename(p: string): string {
	return p.slice(p.lastIndexOf("/") + 1);
}

/** Normalize "a/./b/../c" → "a/c". Returns null if it climbs above the root. */
export function normalize(p: string): string | null {
	const out: string[] = [];
	for (const seg of p.split("/")) {
		if (seg === "" || seg === ".") continue;
		if (seg === "..") {
			if (out.length === 0) return null;
			out.pop();
		} else out.push(seg);
	}
	return out.join("/");
}

function decode(s: string): string {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
}

/**
 * Resolve a link target or path-field value written in the file at `fromPath`.
 * 1. With a URI scheme → external. 2. Leading "/" → from the bundle root.
 * 3. Otherwise → from the directory of the containing file.
 */
export function resolveTarget(target: string, fromPath: string): Resolved {
	let t = target.trim();
	if (t.startsWith("<") && t.endsWith(">")) t = t.slice(1, -1);
	if (SCHEME_RE.test(t) || t.startsWith("//")) return { kind: "external", url: t };

	let fragment: string | undefined;
	const hash = t.indexOf("#");
	if (hash >= 0) {
		fragment = decode(t.slice(hash + 1));
		t = t.slice(0, hash);
	}
	const q = t.indexOf("?");
	if (q >= 0) t = t.slice(0, q);
	if (t === "") return { kind: "self", fragment };

	const isDir = t.endsWith("/");
	const raw = decode(t);
	const joined = raw.startsWith("/") ? raw : `${dirname(fromPath)}/${raw}`;
	const path = normalize(joined);
	if (path === null) return { kind: "outside" };
	return { kind: "internal", path, isDir: isDir || path === "", fragment };
}

/** Encode a bundle path for use as a Markdown link target (spaces etc. percent-encoded). */
export function encodePath(p: string): string {
	return p
		.split("/")
		.map((s) => encodeURIComponent(s))
		.join("/");
}

/** Link target from `fromPath` to `toPath`, bundle-absolute ("/x/y.md") or relative ("../x/y.md"). */
export function linkTarget(toPath: string, fromPath: string, style: "absolute" | "relative"): string {
	if (style === "absolute") return "/" + encodePath(toPath);
	const from = dirname(fromPath).split("/").filter(Boolean);
	const to = toPath.split("/");
	let i = 0;
	while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
	const up = from.slice(i).map(() => "..");
	const rel = [...up, ...to.slice(i)].join("/");
	return encodePath(rel.startsWith("../") ? rel : `./${rel}`);
}

/** Folder paths (vault-relative) that contain at least one of `paths`. */
export function ancestorFolders(paths: Iterable<string>): Set<string> {
	const out = new Set<string>();
	for (const p of paths) {
		let i = p.lastIndexOf("/");
		while (i > 0) {
			const d = p.slice(0, i);
			if (out.has(d)) break;
			out.add(d);
			i = d.lastIndexOf("/");
		}
	}
	return out;
}

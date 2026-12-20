import { describe, expect, it } from "vitest";
import { appendLogEntry, formatLogBullet, parseLog } from "../src/okf/log";
import { parsePage } from "../src/okf/page";
import { ancestorFolders, linkTarget, resolveTarget } from "../src/okf/paths";

describe("resolveTarget (OKF §6)", () => {
	it("resolves root-relative, relative, external, outside", () => {
		expect(resolveTarget("/concepts/rto.md", "methods/bia.md")).toMatchObject({ kind: "internal", path: "concepts/rto.md" });
		expect(resolveTarget("../concepts/rto.md#def", "methods/bia.md")).toMatchObject({ path: "concepts/rto.md", fragment: "def" });
		expect(resolveTarget("rto.md", "concepts/mtpd.md")).toMatchObject({ path: "concepts/rto.md" });
		expect(resolveTarget("my%20concept.md", "x.md")).toMatchObject({ path: "my concept.md" });
		expect(resolveTarget("https://bsi.bund.de", "x.md").kind).toBe("external");
		expect(resolveTarget("../../raw/a.md", "concepts/x.md").kind).toBe("outside");
		expect(resolveTarget("concepts/", "index.md")).toMatchObject({ path: "concepts", isDir: true });
	});
	it("builds link targets", () => {
		expect(linkTarget("concepts/a b.md", "log.md", "absolute")).toBe("/concepts/a%20b.md");
		expect(linkTarget("concepts/rto.md", "methods/bia.md", "relative")).toBe("../concepts/rto.md");
		expect(linkTarget("concepts/rto.md", "concepts/mtpd.md", "relative")).toBe("./rto.md");
	});
});

describe("parsePage", () => {
	const text = `---
type: Concept
title: RTO
---

# Definition

See [MTPD](/concepts/mtpd.md) and [[RPO]].[^bsi-200-4-s12]

\`\`\`
[not a link](/x.md)
\`\`\`

[ref]: ./other.md
`;
	it("extracts links, wikilinks, footnotes, headings; skips code", () => {
		const p = parsePage("concepts/rto.md", text);
		expect(p.kind).toBe("concept");
		expect(p.links.map((l) => l.target)).toEqual(["/concepts/mtpd.md", "./other.md"]);
		expect(p.wikilinks.map((w) => w.target)).toEqual(["RPO"]);
		expect(p.footnotes[0].label).toBe("bsi-200-4-s12");
		expect(p.headings[0]).toMatchObject({ level: 1, text: "Definition" });
	});
	it("treats index.md/log.md as reserved and files without type as other", () => {
		expect(parsePage("index.md", "---\ntype: X\n---\n").kind).toBe("index");
		expect(parsePage("README.md", "# hi").kind).toBe("other");
	});
	it("reports invalid and duplicate-key YAML", () => {
		expect(parsePage("a.md", "---\ntype: [\n---\n").yamlError).toBeTruthy();
		expect(parsePage("a.md", "---\ntype: A\ntype: B\n---\n").yamlError).toBeTruthy();
	});
});

describe("log.md (OKF §9)", () => {
	const log = "# Update Log\n\n## 2026-12-08\n* **Review**: a\n\n## 2026-12-04\n* **Creation**: b\n";
	it("adds to today's section, newest first", () => {
		const out = appendLogEntry(log, "2026-12-08", formatLogBullet("Update", "c"));
		expect(out).toContain("## 2026-12-08\n* **Update**: c\n* **Review**: a");
	});
	it("creates a new date section above older ones", () => {
		const out = appendLogEntry(log, "2026-12-16", "* x");
		expect(out.indexOf("## 2026-12-16")).toBeLessThan(out.indexOf("## 2026-12-08"));
		expect(parseLog(out)[0]).toEqual({ date: "2026-12-16", verb: undefined, text: "x" });
	});
	it("creates the file", () => {
		expect(appendLogEntry(null, "2026-12-16", "* x")).toBe("# Update Log\n\n## 2026-12-16\n* x\n");
	});
});

describe("ancestorFolders (file tree filter)", () => {
	it("keeps every folder that contains a match", () => {
		expect([...ancestorFolders(["wiki/concepts/a.md", "wiki/concepts/b.md", "wiki/index.md", "top.md"])].sort()).toEqual(["wiki", "wiki/concepts"]);
		expect(ancestorFolders([]).size).toBe(0);
	});
});

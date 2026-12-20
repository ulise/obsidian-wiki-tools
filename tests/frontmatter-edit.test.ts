import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { appendListItem, formatScalar, listKeys, readKey, removeKey, setScalar } from "../src/okf/frontmatter-edit";

const PAGE = `---
type: Concept
title: BAO-Reaktionszeit
description: Zeitraum vom Eintreten eines Schadensereignisses bis zum Ausrufen des Notfalls.
tags: [bia, kennzahl, bao]
lang: de
classification: public
status: draft   # set by agent
generated: { by: claude-code/claude-opus-5-5, at: 2026-10-21T14:59:56Z }
sources:
  - id: bsi-200-4
    resource: /sources/bsi-200-4.md
    title: BSI-Standard 200-4 Business Continuity Management
x-acme-owner: team:wiki
---

# Definition

Body text.
`;

function fm(text: string) {
	return parse(text.split("---")[1]);
}

describe("setScalar", () => {
	it("replaces only the status line and keeps its comment", () => {
		const out = setScalar(PAGE, "status", "stable");
		expect(out).toContain("status: stable   # set by agent");
		expect(out.replace("status: stable", "status: draft")).toBe(PAGE);
	});

	it("inserts a missing key in canonical order (after status)", () => {
		const out = setScalar(PAGE, "superseded_by", "/standards/bsi-200-4.md");
		const keys = listKeys(out);
		expect(keys.indexOf("superseded_by")).toBe(keys.indexOf("status") + 1);
		expect(fm(out).superseded_by).toBe("/standards/bsi-200-4.md");
	});

	it("keeps unknown keys and the body", () => {
		const out = setScalar(PAGE, "status", "deprecated");
		expect(fm(out)["x-acme-owner"]).toBe("team:wiki");
		expect(out.endsWith("# Definition\n\nBody text.\n")).toBe(true);
	});

	it("creates frontmatter when there is none", () => {
		expect(setScalar("# Hi\n", "type", "Concept")).toBe("---\ntype: Concept\n---\n# Hi\n");
	});

	it("quotes ambiguous scalars", () => {
		expect(formatScalar("0.3")).toBe('"0.3"');
		expect(formatScalar("yes")).toBe('"yes"');
		expect(formatScalar("a: b")).toBe('"a: b"');
		expect(formatScalar("human:alice")).toBe("human:alice");
		expect(formatScalar("2026-12-16T10:00:00Z")).toBe("2026-12-16T10:00:00Z");
	});
});

describe("removeKey", () => {
	it("removes a multi-line block", () => {
		const out = removeKey(PAGE, "sources");
		expect(fm(out).sources).toBeUndefined();
		expect(fm(out).generated.by).toBe("claude-code/claude-opus-5-5");
	});
});

describe("appendListItem", () => {
	const item = { by: "human:alice", at: "2026-12-16T10:00:00Z" };

	it("adds a new verified list when absent", () => {
		const out = appendListItem(PAGE, "verified", item);
		expect(out).toContain("verified:\n  - { by: human:alice, at: 2026-12-16T10:00:00Z }\nsources:");
		expect(fm(out).verified).toEqual([item]);
	});

	it("appends to an existing block sequence with matching indentation", () => {
		const withList = appendListItem(PAGE, "verified", { by: "process:x", at: "2026-11-01" });
		const out = appendListItem(withList, "verified", item);
		expect(fm(out).verified).toHaveLength(2);
		expect(out).toContain("  - { by: process:x, at: 2026-11-01 }\n  - { by: human:alice");
	});

	it("turns a bare mapping (one-item list per OKF) into a list", () => {
		const bare = PAGE.replace("sources:", "verified: { by: human:a, at: 2026-01-01 }\nsources:");
		const out = appendListItem(bare, "verified", item);
		expect(fm(out).verified).toEqual([{ by: "human:a", at: "2026-01-01" }, item]);
	});

	it("appends to a flow sequence", () => {
		const out = appendListItem(PAGE, "tags", "neu");
		expect(fm(out).tags).toEqual(["bia", "kennzahl", "bao", "neu"]);
	});

	it("readKey reads one key", () => {
		expect(readKey(PAGE, "generated")).toEqual({ by: "claude-code/claude-opus-5-5", at: "2026-10-21T14:59:56Z" });
	});

	it("preserves CRLF", () => {
		const crlf = PAGE.replace(/\n/g, "\r\n");
		const out = setScalar(crlf, "status", "stable");
		expect(out.split("\r\n").length).toBe(crlf.split("\r\n").length);
		expect(out).not.toMatch(/[^\r]\n/);
	});
});

import { describe, expect, it } from "vitest";
import { freshnessOf, statusOf, trustOf } from "../src/okf/model";
import { parseTimestamp } from "../src/okf/time";

describe("timestamps (OKF §5.0)", () => {
	it("accepts date-time with offset and date only", () => {
		expect(parseTimestamp("2026-06-30T14:00:00Z").ok).toBe(true);
		expect(parseTimestamp("2026-06-30T14:00:00+02:00").ok).toBe(true);
		const d = parseTimestamp("2026-06-30");
		expect(d.ok && d.date.toISOString()).toBe("2026-06-30T00:00:00.000Z");
	});
	it("rejects date-time without offset and invalid dates", () => {
		expect(parseTimestamp("2026-06-30T14:00:00")).toEqual({ ok: false, reason: "no-offset" });
		expect(parseTimestamp("2026-02-30")).toEqual({ ok: false, reason: "invalid" });
		expect(parseTimestamp("soon")).toEqual({ ok: false, reason: "invalid" });
	});
});

describe("status (OKF §5.4)", () => {
	it("absent means stable, unknown is not stable", () => {
		expect(statusOf({}).effective).toBe("stable");
		expect(statusOf({ status: "review" }).effective).toBe("unknown");
		expect(statusOf({ status: "draft" }).effective).toBe("draft");
	});
});

describe("trust tiers (OKF §5.3)", () => {
	const gen = { by: "claude-code/x", at: "2026-10-21T14:00:00Z" };
	it("unverified without events", () => {
		expect(trustOf({ generated: gen }).tier).toBe("unverified");
	});
	it("human-reviewed with a current human event (bare mapping accepted)", () => {
		expect(trustOf({ generated: gen, verified: { by: "human:alice", at: "2026-10-21T15:00:00Z" } }).tier).toBe("human-reviewed");
	});
	it("team: actors only give machine-confirmed", () => {
		expect(trustOf({ generated: gen, verified: [{ by: "team:wiki", at: "2026-10-22" }] }).tier).toBe("machine-confirmed");
	});
	it("drops after a rewrite and flags outdated", () => {
		const t = trustOf({ generated: { ...gen, at: "2026-11-01T00:00:00Z" }, verified: [{ by: "human:alice", at: "2026-10-22" }] });
		expect(t.tier).toBe("unverified");
		expect(t.outdated).toBe(true);
	});
	it("ignores incomplete events", () => {
		expect(trustOf({ verified: [{ by: "human:alice" }] }).ignored).toBe(1);
	});
});

describe("freshness (OKF §5.5)", () => {
	const now = new Date("2026-12-16T00:00:00Z");
	it("handles none, fresh, stale, malformed", () => {
		expect(freshnessOf({}, now).state).toBe("none");
		expect(freshnessOf({ stale_after: "" }, now).state).toBe("none");
		expect(freshnessOf({ stale_after: "2027-01-01" }, now).state).toBe("fresh");
		expect(freshnessOf({ stale_after: "2026-12-16" }, now).state).toBe("stale");
		expect(freshnessOf({ stale_after: "next year" }, now).state).toBe("malformed");
	});
});

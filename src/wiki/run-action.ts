/**
 * Run a page action on one or more pages: ask its prompts once, edit each
 * file atomically with vault.process, then write one log entry.
 */
import { Notice, TFile } from "obsidian";
import { ActionDef, applyOps, placeholdersOf, render, TemplateContext } from "../okf/actions";
import { appendLogEntry, formatLogBullet } from "../okf/log";
import { PageRecord } from "../okf/page";
import { linkTarget } from "../okf/paths";
import { addMonthsDate, localDate, nowTimestamp } from "../okf/time";
import { ConfirmModal, PagePickerModal, PromptModal } from "../ui/modals";
import type WikiToolsPlugin from "../main";

export function actionApplies(action: ActionDef, page: PageRecord | undefined): boolean {
	if (!page || page.kind !== "concept") return false;
	const allowed = action.when?.status;
	return !allowed || allowed.includes(page.status.effective);
}

function usesActor(action: ActionDef): boolean {
	return JSON.stringify(action).includes("{{actor}}");
}

export async function runAction(plugin: WikiToolsPlugin, action: ActionDef, files: TFile[]): Promise<void> {
	const { app, settings, store } = plugin;
	const pages = files.map((f) => store.forFile(f)).filter((p): p is PageRecord => !!p && p.kind === "concept");
	if (pages.length === 0) {
		new Notice("No wiki concept pages selected.");
		return;
	}
	if (usesActor(action) && !settings.actor) {
		new Notice('Set "Your actor" (e.g. human:yourname) in the LLM Wiki Tools settings first.');
		return;
	}

	// 1. Prompts, asked once for all pages.
	const answers: Record<string, string> = {};
	for (const ph of placeholdersOf(action)) {
		const key = `${ph.kind}:${ph.label}`;
		if (ph.kind === "page") {
			const candidates = store.concepts().filter((c) => !pages.includes(c));
			const picked = await PagePickerModal.pick(app, candidates, ph.label);
			if (picked === null) return;
			answers[key] = picked === "none" ? "" : "/" + picked.path;
		} else {
			const v = await PromptModal.ask(app, ph.label, ph.kind === "date" ? "date" : "text");
			if (v === null) return;
			answers[key] = v;
		}
	}

	// 2. Confirm bulk or flagged actions.
	if (action.confirm || pages.length > 1) {
		const ok = await ConfirmModal.ask(app, action.name, pages.length === 1 ? `Apply to "${pages[0].title}"?` : `Apply to ${pages.length} pages?`);
		if (!ok) return;
	}

	// 3. Edit.
	const now = new Date();
	const baseVars = { actor: settings.actor, now: nowTimestamp(now), today: localDate(now) };
	const changed: PageRecord[] = [];
	const skippedAll = new Set<string>();
	for (const page of pages) {
		const file = store.fileOf(page);
		if (!file) continue;
		const months = page.type ? plugin.profile?.staleAfterMonths?.[page.type] : undefined;
		const ctx: TemplateContext = {
			answers,
			vars: {
				...baseVars,
				title: page.title,
				path: "/" + page.path,
				profileStaleAfter: months !== undefined && page.trust.generatedAt ? addMonthsDate(page.trust.generatedAt, months) : "",
			},
		};
		let applied = 0;
		await app.vault.process(file, (text) => {
			const r = applyOps(text, action.ops, ctx);
			applied = r.applied;
			r.skipped.forEach((k) => skippedAll.add(k));
			return r.text;
		});
		if (applied > 0) changed.push(page);
	}

	// 4. Log.
	if (changed.length && action.log && settings.logEnabled) {
		const logPath = settings.logPath;
		const links = changed.map((p) => `[${p.title}](${linkTarget(p.path, logPath, settings.linkStyle)})`).join(", ");
		const text = render(action.log.text, { answers, vars: { ...baseVars, links, count: String(changed.length) } });
		await plugin.appendLog(formatLogBullet(action.log.verb, text));
	}

	const skipped = skippedAll.size ? ` (skipped: ${[...skippedAll].join(", ")})` : "";
	new Notice(`${action.name}: ${changed.length} page(s) updated${skipped}.`);
}

export async function appendToLog(plugin: WikiToolsPlugin, bullet: string): Promise<void> {
	const { app, settings, store } = plugin;
	const path = store.vaultPath(settings.logPath);
	const file = app.vault.getFileByPath(path);
	const date = localDate();
	if (file) await app.vault.process(file, (t) => appendLogEntry(t, date, bullet));
	else await app.vault.create(path, appendLogEntry(null, date, bullet));
}

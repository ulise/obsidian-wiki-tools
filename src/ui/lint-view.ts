/**
 * Lint results: grouped by page, filter by severity, click to open at the
 * line, copy as Markdown for the LLM agent.
 */
import { ItemView, MarkdownView, Notice, WorkspaceLeaf } from "obsidian";
import { Finding, formatReport, Severity } from "../okf/lint";
import type WikiToolsPlugin from "../main";

export const VIEW_LINT = "llm-wiki-lint";

export class LintView extends ItemView {
	private findings: Finding[] = [];
	private show: Record<Severity, boolean> = { error: true, warning: true, info: false };
	private code = "";
	private ranAt?: Date;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: WikiToolsPlugin,
	) {
		super(leaf);
	}

	getViewType() {
		return VIEW_LINT;
	}
	getDisplayText() {
		return "Wiki lint";
	}
	getIcon() {
		return "stethoscope";
	}

	async onOpen() {
		this.contentEl.addClass("wiki-tools-lint");
		// The view may open (e.g. restored with the workspace) before the index is built.
		this.registerEvent(this.plugin.store.on("changed", () => this.run()));
		this.run();
	}

	run() {
		try {
			this.findings = this.plugin.lint();
			this.ranAt = new Date();
			this.render();
		} catch (e) {
			console.error("LLM Wiki Tools: lint failed", e);
			const root = this.contentEl;
			root.empty();
			root.createDiv({ cls: "wiki-tools-empty", text: `Lint failed: ${e instanceof Error ? e.message : String(e)}` });
			root.createEl("button", { text: "Run again" }).onclick = () => this.run();
		}
	}

	private render() {
		const root = this.contentEl;
		root.empty();
		const head = root.createDiv("wiki-tools-lint-head");
		const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
		for (const f of this.findings) counts[f.severity]++;

		head.createEl("button", { text: "Run again", cls: "mod-cta" }).onclick = () => this.run();
		head.createEl("button", { text: "Copy report" }).onclick = async () => {
			await navigator.clipboard.writeText(formatReport(this.visible()));
			new Notice("Lint report copied: paste it to your wiki agent.");
		};
		for (const s of ["error", "warning", "info"] as Severity[]) {
			const lab = head.createEl("label", { cls: `wiki-tools-sev wiki-tools-sev-${s}` });
			const cb = lab.createEl("input", { type: "checkbox" });
			cb.checked = this.show[s];
			cb.onchange = () => {
				this.show[s] = cb.checked;
				this.render();
			};
			lab.appendText(` ${counts[s]} ${s}${counts[s] === 1 ? "" : "s"}`);
		}
		const codes = [...new Set(this.findings.map((f) => f.code))].sort();
		const sel = head.createEl("select", { cls: "dropdown" });
		sel.createEl("option", { value: "", text: "All checks" });
		for (const c of codes) sel.createEl("option", { value: c, text: `${c} (${this.findings.filter((f) => f.code === c).length})` });
		sel.value = this.code;
		sel.onchange = () => {
			this.code = sel.value;
			this.render();
		};
		if (this.plugin.profile) head.createDiv({ cls: "wiki-tools-path", text: `Profile: ${this.plugin.profile.name ?? this.plugin.settings.profilePath}` });

		const list = root.createDiv("wiki-tools-lint-list");
		// One group per page; findings arrive sorted by severity, so pages with the worst findings come first.
		const byPage = new Map<string, Finding[]>();
		for (const f of this.visible()) {
			const fs = byPage.get(f.path);
			if (fs) fs.push(f);
			else byPage.set(f.path, [f]);
		}
		for (const [path, findings] of byPage) {
			const page = this.plugin.store.get(path);
			const group = list.createDiv("wiki-tools-lint-group");
			const h = group.createDiv({ cls: "wiki-tools-title", text: page?.title ?? path });
			h.createSpan({ cls: "wiki-tools-path", text: "  /" + path });
			h.onclick = () => this.openFinding(findings[0]);
			for (const f of findings) {
				const row = group.createDiv({ cls: `wiki-tools-finding wiki-tools-sev-${f.severity}` });
				row.createSpan({ cls: "wiki-tools-code", text: f.code });
				row.createSpan({ text: f.message + (f.line ? `  (line ${f.line})` : "") });
				row.onclick = () => this.openFinding(f);
			}
		}
		if (!this.visible().length) list.createDiv({ cls: "wiki-tools-empty", text: "Nothing to report." });
		if (this.ranAt) root.createDiv({ cls: "wiki-tools-path", text: `Checked ${this.plugin.store.all().length} files at ${this.ranAt.toLocaleTimeString()}` });
	}

	private visible(): Finding[] {
		return this.findings.filter((f) => this.show[f.severity] && (!this.code || f.code === this.code));
	}

	private async openFinding(f: Finding) {
		const file = this.app.vault.getFileByPath(this.plugin.store.vaultPath(f.path));
		if (!file) return;
		const leaf = this.app.workspace.getLeaf(false);
		await leaf.openFile(file);
		const view = leaf.view;
		if (f.line && view instanceof MarkdownView) {
			const line = Math.max(0, f.line - 1);
			view.editor.setCursor({ line, ch: 0 });
			view.editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
		}
	}
}

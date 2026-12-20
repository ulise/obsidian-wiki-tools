import { FileSystemAdapter, Menu, normalizePath, Notice, Platform, Plugin, TAbstractFile, TFile, WorkspaceLeaf } from "obsidian";
import { ActionDef } from "./okf/actions";
import { Finding, formatReport, lintBundle } from "./okf/lint";
import { formatLogBullet } from "./okf/log";
import { linkTarget } from "./okf/paths";
import { parseProfile, WikiProfile } from "./okf/profile";
import { DEFAULT_SETTINGS, WikiToolsSettings, WikiToolsSettingTab } from "./settings";
import { ExplorerDecorator } from "./ui/decorations";
import { ExplorerView, VIEW_EXPLORER } from "./ui/explorer-view";
import { LintView, VIEW_LINT } from "./ui/lint-view";
import { LogEntryModal } from "./ui/modals";
import { actionApplies, appendToLog, runAction } from "./wiki/run-action";
import { WikiStore } from "./wiki/store";

const TRUST_SHORT: Record<string, string> = { unverified: "unverified", "machine-confirmed": "machine-confirmed", "human-reviewed": "human-reviewed" };

export default class WikiToolsPlugin extends Plugin {
	settings!: WikiToolsSettings;
	store!: WikiStore;
	decorator!: ExplorerDecorator;
	profile: WikiProfile | null = null;
	private statusEl!: HTMLElement;

	async onload() {
		await this.loadSettings();
		this.store = new WikiStore(this);
		this.decorator = new ExplorerDecorator(this);

		this.registerView(VIEW_EXPLORER, (leaf) => new ExplorerView(leaf, this));
		this.registerView(VIEW_LINT, (leaf) => new LintView(leaf, this));
		this.addSettingTab(new WikiToolsSettingTab(this.app, this));
		this.addRibbonIcon("list-filter", "Open wiki explorer", () => this.openView(VIEW_EXPLORER));

		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass("wiki-tools-statusbar");

		this.registerCommands();
		this.registerMenus();
		this.decorator.register();
		this.registerEvent(this.app.workspace.on("file-open", () => this.updateStatusBar()));
		this.registerEvent(this.store.on("changed", () => this.updateStatusBar()));

		this.app.workspace.onLayoutReady(async () => {
			this.store.register();
			await this.loadProfile(false);
			await this.store.rebuild();
		});
	}

	// ---------------------------------------------------------------- settings

	async loadSettings() {
		const data = ((await this.loadData()) ?? {}) as Partial<WikiToolsSettings>;
		this.settings = { ...structuredClone(DEFAULT_SETTINGS), ...data };
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	/**
	 * Read the wiki profile. Inside the vault through the Vault API; a path
	 * starting with "../" (outside the vault, e.g. ../wiki-profile.yaml) is
	 * read with Node's fs and therefore only on desktop.
	 */
	async loadProfile(notify: boolean): Promise<void> {
		const p = this.settings.profilePath;
		this.profile = null;
		if (!p) return;
		try {
			let text: string;
			if (p.startsWith("../")) {
				const adapter = this.app.vault.adapter;
				if (!Platform.isDesktopApp || !(adapter instanceof FileSystemAdapter))
					throw new Error("a profile outside the vault can only be read on desktop; copy it into the vault");
				text = await readOutsideVault(adapter.getBasePath(), p);
			} else {
				const file = this.app.vault.getFileByPath(normalizePath(p));
				if (!file) throw new Error("file not found in the vault");
				text = await this.app.vault.read(file);
			}
			this.profile = parseProfile(text);
			if (notify) new Notice(`Wiki profile loaded: ${this.profile.name ?? p}`);
		} catch (e) {
			new Notice(`Could not load wiki profile ${p}: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	// ---------------------------------------------------------------- features

	lint(): Finding[] {
		const s = this.settings;
		return lintBundle(this.store.all(), {
			profile: this.profile,
			requiredKeys: s.requiredKeys,
			allowedValues: s.allowedValues,
			checkIndexListing: s.checkIndexListing,
			ignorePaths: s.ignorePaths,
			disabled: s.disabledChecks,
		});
	}

	async appendLog(bullet: string) {
		await appendToLog(this, bullet);
	}

	async openView(type: string): Promise<WorkspaceLeaf | null> {
		const ws = this.app.workspace;
		let leaf: WorkspaceLeaf | null = ws.getLeavesOfType(type)[0] ?? null;
		if (!leaf) {
			leaf = ws.getRightLeaf(false);
			if (!leaf) return null;
			await leaf.setViewState({ type, active: true });
		}
		await ws.revealLeaf(leaf);
		return leaf;
	}

	private async openExplorerWith(kind: string, value: string) {
		const leaf = await this.openView(VIEW_EXPLORER);
		if (leaf?.view instanceof ExplorerView) leaf.view.setFilter(kind, value);
	}

	private registerCommands() {
		this.addCommand({ id: "open-explorer", name: "Open wiki explorer", callback: () => this.openView(VIEW_EXPLORER) });
		this.addCommand({
			id: "run-lint",
			name: "Lint wiki",
			callback: async () => {
				const leaf = await this.openView(VIEW_LINT);
				if (leaf?.view instanceof LintView) leaf.view.run();
			},
		});
		this.addCommand({
			id: "toggle-tree-filter",
			name: "Toggle file tree filter",
			callback: async () => {
				const leaf = await this.openView(VIEW_EXPLORER);
				if (leaf?.view instanceof ExplorerView) leaf.view.toggleTreeFilter();
			},
		});
		this.addCommand({ id: "show-drafts", name: "Show draft pages", callback: () => this.openExplorerWith("status", "draft") });
		this.addCommand({ id: "show-stale", name: "Show stale pages", callback: () => this.openExplorerWith("freshness", "stale") });
		this.addCommand({ id: "show-unverified", name: "Show unverified pages", callback: () => this.openExplorerWith("trust", "unverified") });
		this.addCommand({ id: "show-review-outdated", name: "Show pages changed after review", callback: () => this.openExplorerWith("trust", "outdated") });
		this.addCommand({
			id: "add-log-entry",
			name: "Add log entry",
			callback: () => {
				const page = this.store.forFile(this.app.workspace.getActiveFile());
				const initial = page ? `[${page.title}](${linkTarget(page.path, this.settings.logPath, this.settings.linkStyle)}) ` : "";
				new LogEntryModal(this.app, initial, (verb, text) => void this.appendLog(formatLogBullet(verb, text))).open();
			},
		});
		this.addCommand({
			id: "copy-lint-report",
			name: "Copy lint report for the agent",
			callback: async () => {
				await navigator.clipboard.writeText(formatReport(this.lint().filter((f) => f.severity !== "info")));
				new Notice("Lint report copied.");
			},
		});
		this.addCommand({ id: "reload-profile", name: "Reload wiki profile", callback: () => this.loadProfile(true) });
		this.addCommand({ id: "reindex", name: "Rebuild wiki index", callback: () => this.store.rebuild() });

		for (const action of this.settings.actions) this.addActionCommand(action);
	}

	private addActionCommand(action: ActionDef) {
		this.addCommand({
			id: `action-${action.id}`,
			name: `Page: ${action.name}`,
			icon: action.icon,
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				const current = this.settings.actions.find((a) => a.id === action.id);
				if (!file || !current || !actionApplies(current, this.store.forFile(file))) return false;
				if (!checking) void runAction(this, current, [file]);
				return true;
			},
		});
	}

	private registerMenus() {
		const addItems = (menu: Menu, files: TAbstractFile[]) => {
			const tfiles = files.filter((f): f is TFile => f instanceof TFile);
			const pages = tfiles.map((f) => this.store.forFile(f));
			if (!pages.some((p) => p?.kind === "concept")) return;
			for (const action of this.settings.actions) {
				const targets = tfiles.filter((_, i) => actionApplies(action, pages[i]));
				if (!targets.length) continue;
				menu.addItem((item) =>
					item
						.setSection("wiki-tools")
						.setTitle(`Wiki: ${action.name}${tfiles.length > 1 ? ` (${targets.length})` : ""}`)
						.setIcon(action.icon ?? "wand")
						.onClick(() => void runAction(this, action, targets)),
				);
			}
		};
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => addItems(menu, [file])));
		this.registerEvent(this.app.workspace.on("files-menu", (menu, files) => addItems(menu, files)));
	}

	private updateStatusBar() {
		const page = this.store?.forFile(this.app.workspace.getActiveFile());
		const el = this.statusEl;
		el.empty();
		if (!page || page.kind !== "concept") return;
		const s = page.status;
		el.createSpan({ cls: "wiki-tools-dot", attr: { "data-wiki-status": s.effective } });
		const parts = [s.raw ?? "stable (implicit)", TRUST_SHORT[page.trust.tier]];
		if (page.trust.outdated) parts.push("changed after review");
		if (page.freshness.state === "stale") parts.push("stale");
		if (page.freshness.state === "malformed") parts.push("stale_after malformed");
		el.createSpan({ text: ` ${parts.join(" · ")}` });
		el.setAttribute("aria-label", `${page.type ?? ""} · /${page.path}`);
	}
}

/** Desktop only: read a file relative to the vault folder with Node's fs, loaded only inside the Platform.isDesktopApp guard. */
async function readOutsideVault(vaultBase: string, relPath: string): Promise<string> {
	if (Platform.isDesktopApp) {
		// require(), not import(): esbuild keeps import() of an external module, and the renderer cannot resolve "fs".
		const fs = require("fs") as typeof import("fs");
		const path = require("path") as typeof import("path");
		return fs.promises.readFile(path.resolve(vaultBase, relPath), "utf8");
	}
	throw new Error("only available on desktop");
}

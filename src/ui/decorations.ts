/**
 * File explorer decorations and the file tree filter.
 *
 * Only data attributes and CSS classes are set; all styling lives in
 * styles.css (colors are CSS variables, themable via a snippet or the Style
 * Settings plugin). Obsidian has no API for decorating or filtering the file
 * explorer, so this works on its DOM (`.nav-file-title[data-path]`), is
 * re-applied when the explorer re-renders, and is fully removed on unload.
 */
import { debounce } from "obsidian";
import { ancestorFolders } from "../okf/paths";
import type WikiToolsPlugin from "../main";

const ATTRS = ["data-wiki-status", "data-wiki-stale", "data-wiki-trust"];
const HIDDEN = "wiki-tools-hidden";
const FILTERED = "wiki-tools-tree-filtered";
const MODE_CLASSES = ["wiki-tools-color-dot", "wiki-tools-color-text"];

export interface TreeFilter {
	/** Vault paths of the files to keep visible. */
	paths: Set<string>;
	/** Banner text shown above the file tree. */
	label: string;
}

export class ExplorerDecorator {
	private observers: MutationObserver[] = [];
	private schedule = debounce(() => this.apply(), 100, true);
	private treeFilter: TreeFilter | null = null;
	private treeFolders = new Set<string>();

	constructor(private plugin: WikiToolsPlugin) {}

	/** Show only these files (and their folders) in the file explorer; null restores the full tree. */
	setTreeFilter(filter: TreeFilter | null): void {
		this.treeFilter = filter;
		this.treeFolders = filter ? ancestorFolders(filter.paths) : new Set();
		this.apply();
	}

	get treeFilterActive(): boolean {
		return this.treeFilter !== null;
	}

	register(): void {
		const ws = this.plugin.app.workspace;
		ws.onLayoutReady(() => this.attach());
		this.plugin.registerEvent(ws.on("layout-change", () => this.attach()));
		this.plugin.registerEvent(this.plugin.store.on("changed", () => this.schedule()));
		this.plugin.register(() => this.detach(true));
	}

	refresh(): void {
		this.apply();
	}

	private explorers(): HTMLElement[] {
		return this.plugin.app.workspace.getLeavesOfType("file-explorer").map((l) => l.view.containerEl);
	}

	private attach(): void {
		this.detach(false);
		for (const el of this.explorers()) {
			const obs = new MutationObserver(() => this.schedule());
			obs.observe(el, { childList: true, subtree: true });
			this.observers.push(obs);
		}
		this.apply();
	}

	private detach(clear: boolean): void {
		this.observers.forEach((o) => o.disconnect());
		this.observers = [];
		if (!clear) return;
		for (const root of this.explorers()) {
			root.removeClasses(MODE_CLASSES);
			root.querySelectorAll<HTMLElement>(".nav-file-title[data-wiki-status]").forEach((el) => ATTRS.forEach((a) => el.removeAttribute(a)));
			root.querySelectorAll<HTMLElement>(`.${HIDDEN}`).forEach((el) => el.removeClass(HIDDEN));
			root.querySelectorAll<HTMLElement>(`.${FILTERED}`).forEach((el) => {
				el.removeClass(FILTERED);
				el.removeAttribute("data-wiki-filter-label");
			});
		}
	}

	private applyTreeFilter(root: HTMLElement): void {
		const files = root.querySelector<HTMLElement>(".nav-files-container") ?? root;
		const f = this.treeFilter;
		files.toggleClass(FILTERED, !!f);
		if (f) files.setAttribute("data-wiki-filter-label", f.label);
		else files.removeAttribute("data-wiki-filter-label");

		root.querySelectorAll<HTMLElement>(".nav-file-title[data-path]").forEach((el) => {
			const item = el.closest<HTMLElement>(".nav-file") ?? el;
			item.toggleClass(HIDDEN, !!f && !f.paths.has(el.dataset.path ?? ""));
		});
		root.querySelectorAll<HTMLElement>(".nav-folder-title[data-path]").forEach((el) => {
			const path = el.dataset.path ?? "";
			if (path === "" || path === "/") return; // vault root
			const item = el.closest<HTMLElement>(".nav-folder") ?? el;
			item.toggleClass(HIDDEN, !!f && !this.treeFolders.has(path));
		});
	}

	private apply(): void {
		const { store, settings } = this.plugin;
		for (const root of this.explorers()) {
			root.removeClasses(MODE_CLASSES);
			if (settings.colorMode !== "off") root.addClass(`wiki-tools-color-${settings.colorMode}`);
			this.applyTreeFilter(root);
			root.querySelectorAll<HTMLElement>(".nav-file-title[data-path]").forEach((el) => {
				const bp = store.bundlePath(el.dataset.path ?? "");
				const page = bp ? store.get(bp) : undefined;
				if (!page || page.kind !== "concept" || settings.colorMode === "off") {
					ATTRS.forEach((a) => el.removeAttribute(a));
					return;
				}
				el.setAttribute("data-wiki-status", page.status.effective);
				const stale = settings.markStale && (page.freshness.state === "stale" || page.freshness.state === "malformed");
				if (stale) el.setAttribute("data-wiki-stale", page.freshness.state);
				else el.removeAttribute("data-wiki-stale");
				if (settings.markTrust && page.trust.tier === "human-reviewed") el.setAttribute("data-wiki-trust", page.trust.tier);
				else el.removeAttribute("data-wiki-trust");
			});
		}
	}
}

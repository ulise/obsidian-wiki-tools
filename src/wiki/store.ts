/**
 * In-memory index of the bundle: one PageRecord per Markdown file under the
 * bundle root, kept current from vault events. Emits "changed" (debounced).
 */
import { debounce, Events, TAbstractFile, TFile } from "obsidian";
import { parsePage, PageRecord } from "../okf/page";
import type WikiToolsPlugin from "../main";

export class WikiStore extends Events {
	private pages = new Map<string, PageRecord>();
	private notify = debounce(() => this.trigger("changed"), 250, true);
	ready = false;

	constructor(private plugin: WikiToolsPlugin) {
		super();
	}

	get root(): string {
		return this.plugin.settings.bundleRoot;
	}

	/** Bundle path ("concepts/x.md") of a vault path, or null if outside the bundle (OKF §3.2: dot-paths excluded). */
	bundlePath(vaultPath: string): string | null {
		const root = this.root;
		let rel = vaultPath;
		if (root) {
			if (!vaultPath.startsWith(root + "/")) return null;
			rel = vaultPath.slice(root.length + 1);
		}
		if (rel.split("/").some((s) => s.startsWith("."))) return null;
		return rel;
	}

	vaultPath(bundlePath: string): string {
		return this.root ? `${this.root}/${bundlePath}` : bundlePath;
	}

	fileOf(page: PageRecord): TFile | null {
		return this.plugin.app.vault.getFileByPath(this.vaultPath(page.path));
	}

	get(bundlePath: string): PageRecord | undefined {
		return this.pages.get(bundlePath);
	}

	forFile(file: TAbstractFile | null | undefined): PageRecord | undefined {
		if (!file) return undefined;
		const bp = this.bundlePath(file.path);
		return bp ? this.pages.get(bp) : undefined;
	}

	all(): PageRecord[] {
		return [...this.pages.values()];
	}

	concepts(): PageRecord[] {
		return this.all().filter((p) => p.kind === "concept");
	}

	async rebuild(): Promise<void> {
		this.pages.clear();
		const files = this.plugin.app.vault.getMarkdownFiles();
		await Promise.all(files.map((f) => this.update(f, false)));
		this.ready = true;
		this.trigger("changed");
	}

	async update(file: TAbstractFile, notify = true): Promise<void> {
		if (!(file instanceof TFile) || file.extension !== "md") return;
		const bp = this.bundlePath(file.path);
		if (bp === null) return;
		const text = await this.plugin.app.vault.cachedRead(file);
		this.pages.set(bp, parsePage(bp, text));
		if (notify) this.notify();
	}

	remove(vaultPath: string): void {
		const bp = this.bundlePath(vaultPath);
		if (bp !== null && this.pages.delete(bp)) this.notify();
	}

	/** Wire vault events. Call once from onload. */
	register(): void {
		const { vault } = this.plugin.app;
		this.plugin.registerEvent(vault.on("modify", (f) => this.update(f)));
		this.plugin.registerEvent(vault.on("create", (f) => this.ready && this.update(f)));
		this.plugin.registerEvent(vault.on("delete", (f) => this.remove(f.path)));
		this.plugin.registerEvent(
			vault.on("rename", (f, old) => {
				this.remove(old);
				void this.update(f);
			}),
		);
	}
}

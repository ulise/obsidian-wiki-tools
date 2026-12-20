/**
 * Wiki explorer: filter concepts by frontmatter facets, trust tier and
 * freshness; open them; apply actions to the selection.
 */
import { ItemView, Menu, setIcon, WorkspaceLeaf } from "obsidian";
import { facetValues, TRUST_TIERS } from "../okf/model";
import { PageRecord } from "../okf/page";
import { actionApplies, runAction } from "../wiki/run-action";
import type WikiToolsPlugin from "../main";

export const VIEW_EXPLORER = "llm-wiki-explorer";

const ANY = "";
const NONE = "\u0000none";
type SortKey = "title" | "path" | "generated" | "status";

const TRUST_LABEL: Record<string, string> = {
	unverified: "Unverified",
	"machine-confirmed": "Machine-confirmed",
	"human-reviewed": "Human-reviewed",
	outdated: "Review outdated",
};

export class ExplorerView extends ItemView {
	private facets = new Map<string, string>();
	private trust = ANY;
	private freshness = ANY;
	private search = "";
	private sort: SortKey = "title";
	/** Mirror the current result in Obsidian's file tree (hide everything else). */
	treeFilter = false;
	private selected = new Set<string>();
	private controlsEl!: HTMLElement;
	private barEl!: HTMLElement;
	private listEl!: HTMLElement;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: WikiToolsPlugin,
	) {
		super(leaf);
	}

	getViewType() {
		return VIEW_EXPLORER;
	}
	getDisplayText() {
		return "Wiki explorer";
	}
	getIcon() {
		return "list-filter";
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("wiki-tools-explorer");
		this.controlsEl = root.createDiv("wiki-tools-controls");
		this.barEl = root.createDiv("wiki-tools-bar");
		this.listEl = root.createDiv("wiki-tools-list");
		this.registerEvent(this.plugin.store.on("changed", () => this.render()));
		this.render();
	}

	async onClose() {
		this.plugin.decorator.setTreeFilter(null);
	}

	toggleTreeFilter(on = !this.treeFilter) {
		this.treeFilter = on;
		this.render();
	}

	private describeFilter(): string {
		const parts: string[] = [];
		for (const [k, v] of this.facets) if (v !== ANY) parts.push(`${k}: ${v === NONE ? "(none)" : v}`);
		if (this.trust) parts.push(`trust: ${TRUST_LABEL[this.trust] ?? this.trust}`);
		if (this.freshness) parts.push(`freshness: ${this.freshness}`);
		if (this.search) parts.push(`"${this.search}"`);
		return parts.length ? parts.join(", ") : "all concepts";
	}

	/** Show exactly one filter, e.g. from a command ("show stale pages"): other filters are reset first. */
	setFilter(kind: string, value: string) {
		this.clearFilters();
		if (kind === "trust") this.trust = value;
		else if (kind === "freshness") this.freshness = value;
		else this.facets.set(kind, value);
		this.render();
	}

	private matches(p: PageRecord): boolean {
		for (const [key, want] of this.facets) {
			if (want === ANY) continue;
			const vals = facetValues(p.fm, key);
			if (want === NONE ? vals.length > 0 : !vals.includes(want)) return false;
		}
		if (this.trust === "outdated" ? !p.trust.outdated : this.trust && p.trust.tier !== this.trust) return false;
		if (this.freshness && p.freshness.state !== this.freshness) return false;
		if (this.search) {
			const q = this.search.toLowerCase();
			if (![p.title, p.path, p.description ?? "", ...p.tags].some((s) => s.toLowerCase().includes(q))) return false;
		}
		return true;
	}

	private sorted(pages: PageRecord[]): PageRecord[] {
		const by: Record<SortKey, (a: PageRecord, b: PageRecord) => number> = {
			title: (a, b) => a.title.localeCompare(b.title),
			path: (a, b) => a.path.localeCompare(b.path),
			generated: (a, b) => (b.trust.generatedAt?.getTime() ?? 0) - (a.trust.generatedAt?.getTime() ?? 0),
			status: (a, b) => a.status.effective.localeCompare(b.status.effective) || a.title.localeCompare(b.title),
		};
		return [...pages].sort(by[this.sort]);
	}

	private render() {
		const concepts = this.plugin.store.concepts();
		this.renderControls(concepts);
		const shown = this.sorted(concepts.filter((p) => this.matches(p)));
		const visible = new Set(shown.map((p) => p.path));
		for (const s of [...this.selected]) if (!visible.has(s)) this.selected.delete(s);
		this.renderBar(shown);
		this.renderList(shown);
		if (this.treeFilter) {
			const paths = new Set(shown.map((p) => this.plugin.store.vaultPath(p.path)));
			this.plugin.decorator.setTreeFilter({ paths, label: `Wiki filter: ${this.describeFilter()} · ${shown.length} pages` });
		} else if (this.plugin.decorator.treeFilterActive) {
			this.plugin.decorator.setTreeFilter(null);
		}
	}

	private select(parent: HTMLElement, label: string, options: [string, string][], value: string, onChange: (v: string) => void) {
		const wrap = parent.createDiv("wiki-tools-filter");
		wrap.createSpan({ text: label, cls: "wiki-tools-filter-label" });
		const sel = wrap.createEl("select", { cls: "dropdown" });
		for (const [v, text] of options) sel.createEl("option", { value: v, text });
		sel.value = options.some(([v]) => v === value) ? value : ANY;
		sel.onchange = () => onChange(sel.value);
	}

	private renderControls(concepts: PageRecord[]) {
		const c = this.controlsEl;
		const hadFocus = activeDocument.activeElement?.classList.contains("wiki-tools-search");
		c.empty();

		const search = c.createEl("input", { type: "search", cls: "wiki-tools-search", placeholder: "Search title, path, tags…" });
		search.value = this.search;
		search.oninput = () => {
			this.search = search.value;
			this.render();
		};
		if (hadFocus) {
			search.focus();
			search.setSelectionRange(search.value.length, search.value.length);
		}

		const grid = c.createDiv("wiki-tools-filters");
		for (const key of this.plugin.settings.filterKeys) {
			const counts = new Map<string, number>();
			let none = 0;
			for (const p of concepts) {
				const vals = facetValues(p.fm, key);
				if (!vals.length) none++;
				for (const v of new Set(vals)) counts.set(v, (counts.get(v) ?? 0) + 1);
			}
			const opts: [string, string][] = [[ANY, "Any"]];
			for (const [v, n] of [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) opts.push([v, `${v} (${n})`]);
			if (none && key !== "status") opts.push([NONE, `(none) (${none})`]);
			this.select(grid, key, opts, this.facets.get(key) ?? ANY, (v) => {
				this.facets.set(key, v);
				this.render();
			});
		}

		const tierCount = (t: string) => concepts.filter((p) => (t === "outdated" ? p.trust.outdated : p.trust.tier === t)).length;
		this.select(
			grid,
			"trust",
			[[ANY, "Any"], ...[...TRUST_TIERS, "outdated"].map((t): [string, string] => [t, `${TRUST_LABEL[t]} (${tierCount(t)})`])],
			this.trust,
			(v) => {
				this.trust = v;
				this.render();
			},
		);
		const freshCount = (s: string) => concepts.filter((p) => p.freshness.state === s).length;
		this.select(
			grid,
			"freshness",
			[
				[ANY, "Any"],
				["stale", `Stale (${freshCount("stale")})`],
				["malformed", `Malformed (${freshCount("malformed")})`],
				["fresh", `Has review date (${freshCount("fresh")})`],
				["none", `No stale_after (${freshCount("none")})`],
			],
			this.freshness,
			(v) => {
				this.freshness = v;
				this.render();
			},
		);
		this.select(
			grid,
			"sort",
			[
				["title", "Title"],
				["path", "Path"],
				["generated", "Last generated"],
				["status", "Status"],
			],
			this.sort,
			(v) => {
				this.sort = v as SortKey;
				this.render();
			},
		);

		const tree = c.createEl("label", { cls: "wiki-tools-tree-toggle" });
		const treeCb = tree.createEl("input", { type: "checkbox" });
		treeCb.checked = this.treeFilter;
		treeCb.onchange = () => this.toggleTreeFilter(treeCb.checked);
		tree.appendText(" Filter file tree (hide non-matching files)");

		const reset = c.createEl("button", { text: "Reset filters", cls: "wiki-tools-reset" });
		reset.onclick = () => {
			this.clearFilters();
			this.render();
		};
	}

	private clearFilters() {
		this.facets.clear();
		this.trust = this.freshness = this.search = ANY;
	}

	private renderBar(shown: PageRecord[]) {
		const b = this.barEl;
		b.empty();
		const all = b.createEl("input", { type: "checkbox" });
		all.checked = shown.length > 0 && this.selected.size === shown.length;
		all.indeterminate = this.selected.size > 0 && this.selected.size < shown.length;
		all.onchange = () => {
			this.selected = all.checked ? new Set(shown.map((p) => p.path)) : new Set();
			this.render();
		};
		b.createSpan({ text: this.selected.size ? `${this.selected.size} of ${shown.length} selected` : `${shown.length} pages`, cls: "wiki-tools-count" });

		const act = b.createEl("button", { text: "Actions", cls: "wiki-tools-actions-btn" });
		setIcon(act.createSpan(), "chevron-down");
		act.disabled = this.selected.size === 0;
		act.onclick = (e) => {
			const pages = shown.filter((p) => this.selected.has(p.path));
			this.actionMenu(pages).showAtMouseEvent(e);
		};
	}

	private actionMenu(pages: PageRecord[]): Menu {
		const menu = new Menu();
		for (const a of this.plugin.settings.actions) {
			const applicable = pages.filter((p) => actionApplies(a, p));
			if (!applicable.length) continue;
			menu.addItem((i) =>
				i
					.setTitle(applicable.length < pages.length ? `${a.name} (${applicable.length})` : a.name)
					.setIcon(a.icon ?? "wand")
					.onClick(() => {
						const files = applicable.map((p) => this.plugin.store.fileOf(p)).filter((f) => !!f);
						void runAction(this.plugin, a, files);
					}),
			);
		}
		return menu;
	}

	private renderList(shown: PageRecord[]) {
		const l = this.listEl;
		l.empty();
		for (const p of shown) {
			const row = l.createDiv({ cls: "wiki-tools-row" });
			row.dataset.wikiStatus = p.status.effective;
			const cb = row.createEl("input", { type: "checkbox" });
			cb.checked = this.selected.has(p.path);
			cb.onchange = () => {
				if (cb.checked) this.selected.add(p.path);
				else this.selected.delete(p.path);
				this.renderBar(shown);
			};
			row.createSpan({ cls: "wiki-tools-dot", attr: { "aria-label": `status: ${p.status.raw ?? "stable (implicit)"}` } });

			const main = row.createDiv("wiki-tools-main");
			const title = main.createDiv({ cls: "wiki-tools-title", text: p.title });
			main.createDiv({ cls: "wiki-tools-path", text: "/" + p.path });
			title.onclick = (e) => {
				const f = this.plugin.store.fileOf(p);
				if (f) void this.app.workspace.getLeaf(e.ctrlKey || e.metaKey ? "tab" : false).openFile(f);
			};

			const badges = row.createDiv("wiki-tools-badges");
			if (p.type) badges.createSpan({ cls: "wiki-tools-badge", text: p.type });
			const tier = badges.createSpan({ cls: `wiki-tools-badge wiki-tools-trust-${p.trust.tier}`, attr: { "aria-label": TRUST_LABEL[p.trust.tier] } });
			setIcon(tier, p.trust.tier === "human-reviewed" ? "user-check" : p.trust.tier === "machine-confirmed" ? "bot" : "circle-dashed");
			if (p.trust.outdated) setIcon(badges.createSpan({ cls: "wiki-tools-badge mod-warning", attr: { "aria-label": TRUST_LABEL.outdated } }), "history");
			if (p.freshness.state === "stale" || p.freshness.state === "malformed")
				setIcon(badges.createSpan({ cls: "wiki-tools-badge mod-warning", attr: { "aria-label": `stale_after: ${p.freshness.state}` } }), "hourglass");

			row.oncontextmenu = (e) => {
				e.preventDefault();
				const targets = this.selected.has(p.path) ? shown.filter((x) => this.selected.has(x.path)) : [p];
				this.actionMenu(targets).showAtMouseEvent(e);
			};
		}
		if (!shown.length) l.createDiv({ cls: "wiki-tools-empty", text: this.plugin.store.ready ? "No pages match." : "Indexing…" });
	}
}

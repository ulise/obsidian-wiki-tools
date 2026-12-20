import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import { ActionDef, DEFAULT_ACTIONS, validateActions } from "./okf/actions";
import { FINDING_CODES } from "./okf/lint";
import type WikiToolsPlugin from "./main";

export type ColorMode = "dot" | "text" | "off";

export interface WikiToolsSettings {
	/** Vault folder that is the OKF bundle root ("" = vault root). */
	bundleRoot: string;
	/** Actor written into verified[].by, e.g. human:alice (OKF §7). */
	actor: string;
	/** Wiki profile YAML, relative to the vault root; may point outside it on desktop (e.g. ../wiki-profile.yaml). */
	profilePath: string;

	colorMode: ColorMode;
	markStale: boolean;
	markTrust: boolean;
	/** Frontmatter keys offered as filters in the explorer. */
	filterKeys: string[];

	logEnabled: boolean;
	/** Bundle-relative path of the log that actions write to. */
	logPath: string;
	linkStyle: "absolute" | "relative";

	requiredKeys: string[];
	allowedValues: Record<string, string[]>;
	checkIndexListing: boolean;
	ignorePaths: string[];
	disabledChecks: string[];

	actions: ActionDef[];
}

export const DEFAULT_SETTINGS: WikiToolsSettings = {
	bundleRoot: "",
	actor: "",
	profilePath: "",
	colorMode: "dot",
	markStale: true,
	markTrust: true,
	filterKeys: ["type", "status", "classification", "lang", "tags"],
	logEnabled: true,
	logPath: "log.md",
	linkStyle: "absolute",
	requiredKeys: [],
	allowedValues: {},
	checkIndexListing: true,
	ignorePaths: ["README.md", "AGENTS.md", "CLAUDE.md"],
	disabledChecks: [],
	actions: DEFAULT_ACTIONS,
};

const list = (s: string) =>
	s
		.split(",")
		.map((x) => x.trim())
		.filter(Boolean);

function formatAllowed(m: Record<string, string[]>): string {
	return Object.entries(m)
		.map(([k, v]) => `${k}: ${v.join(", ")}`)
		.join("\n");
}

function parseAllowed(s: string): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	for (const line of s.split("\n")) {
		const i = line.indexOf(":");
		if (i > 0) out[line.slice(0, i).trim()] = list(line.slice(i + 1));
	}
	return out;
}

export class WikiToolsSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: WikiToolsPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		const save = async (reindex = false) => {
			await this.plugin.saveSettings();
			if (reindex) await this.plugin.store.rebuild();
		};
		containerEl.empty();

		new Setting(containerEl).setName("Bundle").setHeading();
		new Setting(containerEl)
			.setName("Bundle root")
			.setDesc('Vault folder that holds the OKF bundle (its root index.md). Empty means the vault root. Links starting with "/" resolve from here.')
			.addText((t) =>
				t.setPlaceholder("(vault root)").setValue(s.bundleRoot).onChange(async (v) => {
					s.bundleRoot = v.trim().replace(/^\/+|\/+$/g, "");
					await save(true);
				}),
			);
		new Setting(containerEl)
			.setName("Your actor")
			.setDesc('Written into verified[].by when you review a page. Use "human:<id>" so pages reach the human-reviewed trust tier (OKF §7).')
			.addText((t) =>
				t.setPlaceholder("human:yourname").setValue(s.actor).onChange(async (v) => {
					s.actor = v.trim();
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Wiki profile")
			.setDesc("Optional project vocabulary (directories → types, required sections, stale_after months, langs). Path relative to the vault root; ../ works on desktop.")
			.addText((t) =>
				t.setPlaceholder("../wiki-profile.yaml").setValue(s.profilePath).onChange(async (v) => {
					s.profilePath = v.trim();
					await save();
				}),
			)
			.addButton((b) => b.setButtonText("Reload").onClick(() => this.plugin.loadProfile(true)));

		new Setting(containerEl).setName("Display").setHeading();
		new Setting(containerEl)
			.setName("Color files by status")
			.setDesc("In the file explorer: a colored dot, colored file names, or nothing.")
			.addDropdown((d) =>
				d
					.addOptions({ dot: "Dot", text: "Text color", off: "Off" })
					.setValue(s.colorMode)
					.onChange(async (v) => {
						s.colorMode = v as ColorMode;
						await save();
						this.plugin.decorator.refresh();
					}),
			);
		new Setting(containerEl)
			.setName("Status colors")
			.setDesc("Colors are CSS variables (--wiki-status-draft, -stable, -deprecated, -unknown). Change them with a CSS snippet or the Style Settings plugin.");
		new Setting(containerEl).setName("Mark stale pages").setDesc("Hourglass after pages past stale_after (or with a malformed one).").addToggle((t) =>
			t.setValue(s.markStale).onChange(async (v) => {
				s.markStale = v;
				await save();
				this.plugin.decorator.refresh();
			}),
		);
		new Setting(containerEl).setName("Mark human-reviewed pages").setDesc("Check mark after pages whose current trust tier is human-reviewed.").addToggle((t) =>
			t.setValue(s.markTrust).onChange(async (v) => {
				s.markTrust = v;
				await save();
				this.plugin.decorator.refresh();
			}),
		);
		new Setting(containerEl)
			.setName("Filter properties")
			.setDesc("Frontmatter keys offered as filters in the Wiki explorer, comma separated.")
			.addText((t) =>
				t.setValue(s.filterKeys.join(", ")).onChange(async (v) => {
					s.filterKeys = list(v);
					await save();
					this.plugin.store.trigger("changed");
				}),
			);

		new Setting(containerEl).setName("Log").setHeading();
		new Setting(containerEl).setName("Log actions").setDesc("Append an entry to log.md (OKF §9) for each action that defines one.").addToggle((t) =>
			t.setValue(s.logEnabled).onChange(async (v) => {
				s.logEnabled = v;
				await save();
			}),
		);
		new Setting(containerEl).setName("Log file").setDesc("Relative to the bundle root.").addText((t) =>
			t.setValue(s.logPath).onChange(async (v) => {
				s.logPath = v.trim() || "log.md";
				await save();
			}),
		);
		new Setting(containerEl)
			.setName("Link style")
			.setDesc("How links to pages are written into log entries.")
			.addDropdown((d) =>
				d
					.addOptions({ absolute: "Bundle-absolute (/dir/page.md)", relative: "Relative (./page.md)" })
					.setValue(s.linkStyle)
					.onChange(async (v) => {
						s.linkStyle = v as "absolute" | "relative";
						await save();
					}),
			);

		new Setting(containerEl).setName("Lint").setHeading();
		new Setting(containerEl)
			.setName("Required keys")
			.setDesc("Keys every concept must have besides type, comma separated (e.g. classification, generated).")
			.addText((t) =>
				t.setValue(s.requiredKeys.join(", ")).onChange(async (v) => {
					s.requiredKeys = list(v);
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Allowed values")
			.setDesc('One key per line: "classification: public, internal". lang defaults to the profile\'s langs.')
			.addTextArea((t) => {
				t.setValue(formatAllowed(s.allowedValues)).onChange(async (v) => {
					s.allowedValues = parseAllowed(v);
					await save();
				});
				t.inputEl.rows = 3;
			});
		new Setting(containerEl).setName("Check index listing").setDesc("Report concepts missing from their directory's index.md.").addToggle((t) =>
			t.setValue(s.checkIndexListing).onChange(async (v) => {
				s.checkIndexListing = v;
				await save();
			}),
		);
		new Setting(containerEl)
			.setName("Ignored paths")
			.setDesc('Not wiki pages. File names match anywhere; entries ending in "/" are folder prefixes.')
			.addText((t) =>
				t.setValue(s.ignorePaths.join(", ")).onChange(async (v) => {
					s.ignorePaths = list(v);
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Disabled checks")
			.setDesc(`Comma separated codes. Available: ${Object.keys(FINDING_CODES).join(", ")}`)
			.addText((t) =>
				t.setValue(s.disabledChecks.join(", ")).onChange(async (v) => {
					s.disabledChecks = list(v);
					await save();
				}),
			);

		new Setting(containerEl).setName("Actions").setHeading();
		const desc = containerEl.createDiv({ cls: "setting-item-description wiki-tools-actions-help" });
		desc.setText(
			"JSON list of actions. Ops: set {key, value}, remove {key}, append {key, item}. Templates: {{actor}} {{now}} {{today}} {{prompt:Label}} {{date:Label}} {{page:Label}} {{profileStaleAfter}} {{title}} {{path}}; log text also {{links}} {{count}}. An op whose value renders empty is skipped. Changes to commands apply after reloading the plugin.",
		);
		const area = containerEl.createEl("textarea", { cls: "wiki-tools-actions-json" });
		area.value = JSON.stringify(s.actions, null, 2);
		area.rows = 18;
		const status = containerEl.createDiv({ cls: "wiki-tools-actions-status" });
		area.addEventListener("blur", () => {
			let parsed: unknown;
			try {
				parsed = JSON.parse(area.value);
				const err = validateActions(parsed);
				if (err) throw new Error(err);
			} catch (e) {
				status.setText(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
				status.addClass("mod-warning");
				return;
			}
			s.actions = parsed as ActionDef[];
			void save().then(() => {
				status.setText("Saved.");
				status.removeClass("mod-warning");
			});
		});
		new Setting(containerEl).addButton((b) =>
			b.setButtonText("Reset actions to defaults").onClick(async () => {
				s.actions = structuredClone(DEFAULT_ACTIONS);
				await save();
				area.value = JSON.stringify(s.actions, null, 2);
				new Notice("Actions reset.");
			}),
		);
	}
}

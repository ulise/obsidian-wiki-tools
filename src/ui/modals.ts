import { App, FuzzySuggestModal, Modal, Setting } from "obsidian";
import { LOG_VERBS } from "../okf/log";
import { PageRecord } from "../okf/page";

/** Free-text or date prompt. Resolves to the value, "" for an empty answer, or null when cancelled. */
export class PromptModal extends Modal {
	private value = "";
	private done = false;

	constructor(
		app: App,
		private label: string,
		private kind: "text" | "date",
		private resolve: (v: string | null) => void,
	) {
		super(app);
	}

	static ask(app: App, label: string, kind: "text" | "date" = "text"): Promise<string | null> {
		return new Promise((resolve) => new PromptModal(app, label, kind, resolve).open());
	}

	onOpen(): void {
		this.setTitle(this.label);
		const submit = () => {
			if (this.kind === "date" && this.value && !/^\d{4}-\d{2}-\d{2}$/.test(this.value)) return;
			this.done = true;
			this.resolve(this.value.trim());
			this.close();
		};
		new Setting(this.contentEl).addText((t) => {
			if (this.kind === "date") t.inputEl.type = "date";
			t.onChange((v) => (this.value = v));
			t.inputEl.addEventListener("keydown", (e) => {
				if (e.key === "Enter") submit();
			});
			window.setTimeout(() => t.inputEl.focus(), 0);
		});
		new Setting(this.contentEl).addButton((b) => b.setButtonText("OK").setCta().onClick(submit));
	}

	onClose(): void {
		if (!this.done) this.resolve(null);
		this.contentEl.empty();
	}
}

const NONE = "(none)";

/** Pick a concept page. Resolves to the page, "none", or null when cancelled. */
export class PagePickerModal extends FuzzySuggestModal<PageRecord | typeof NONE> {
	private chosen = false;

	constructor(
		app: App,
		private pages: PageRecord[],
		label: string,
		private resolve: (v: PageRecord | "none" | null) => void,
	) {
		super(app);
		this.setPlaceholder(label);
	}

	static pick(app: App, pages: PageRecord[], label: string): Promise<PageRecord | "none" | null> {
		return new Promise((resolve) => new PagePickerModal(app, pages, label, resolve).open());
	}

	getItems() {
		return [NONE as typeof NONE, ...this.pages];
	}

	getItemText(item: PageRecord | typeof NONE): string {
		return item === NONE ? NONE : `${item.title} — /${item.path}`;
	}

	onChooseItem(item: PageRecord | typeof NONE): void {
		this.chosen = true;
		this.resolve(item === NONE ? "none" : item);
	}

	onClose(): void {
		super.onClose();
		// onChooseItem runs after onClose in some versions; defer the cancel check.
		window.setTimeout(() => {
			if (!this.chosen) this.resolve(null);
		}, 0);
	}
}

export class ConfirmModal extends Modal {
	private answered = false;

	constructor(
		app: App,
		private title: string,
		private body: string,
		private resolve: (ok: boolean) => void,
	) {
		super(app);
	}

	static ask(app: App, title: string, body: string): Promise<boolean> {
		return new Promise((resolve) => new ConfirmModal(app, title, body, resolve).open());
	}

	onOpen(): void {
		this.setTitle(this.title);
		this.contentEl.createEl("p", { text: this.body });
		new Setting(this.contentEl)
			.addButton((b) =>
				b.setButtonText("Apply").setCta().onClick(() => {
					this.answered = true;
					this.resolve(true);
					this.close();
				}),
			)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
	}

	onClose(): void {
		if (!this.answered) this.resolve(false);
		this.contentEl.empty();
	}
}

/** Manual log entry: verb + text. */
export class LogEntryModal extends Modal {
	private verb = "Update";
	private text = "";

	constructor(
		app: App,
		private initialText: string,
		private onSubmit: (verb: string, text: string) => void,
	) {
		super(app);
		this.text = initialText;
	}

	onOpen(): void {
		this.setTitle("Add log entry");
		new Setting(this.contentEl).setName("Verb").addDropdown((d) =>
			d
				.addOptions(Object.fromEntries(LOG_VERBS.map((v) => [v, v])))
				.setValue(this.verb)
				.onChange((v) => (this.verb = v)),
		);
		new Setting(this.contentEl).setName("Text").addTextArea((t) => {
			t.setValue(this.initialText).onChange((v) => (this.text = v));
			t.inputEl.rows = 4;
			t.inputEl.addClass("wiki-tools-wide");
		});
		new Setting(this.contentEl).addButton((b) =>
			b
				.setButtonText("Append to log")
				.setCta()
				.onClick(() => {
					if (!this.text.trim()) return;
					this.onSubmit(this.verb, this.text.trim());
					this.close();
				}),
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

#!/usr/bin/env node
// Link the built plugin into a vault for development:
//   npm run link-vault -- path/to/vault
// Creates <vault>/.obsidian/plugins/llm-wiki-tools/ with symlinks to main.js,
// manifest.json and styles.css. Settings (data.json) stay in the vault.
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vault = process.argv[2];
if (!vault || !existsSync(join(vault, ".obsidian"))) {
	console.error("usage: npm run link-vault -- <vault folder containing .obsidian>");
	process.exit(1);
}
const { id } = JSON.parse(readFileSync(join(repo, "manifest.json"), "utf8"));
const target = join(resolve(vault), ".obsidian", "plugins", id);
mkdirSync(target, { recursive: true });
for (const f of ["main.js", "manifest.json", "styles.css"]) {
	const link = join(target, f);
	if (existsSync(link) || (() => { try { return lstatSync(link).isSymbolicLink(); } catch { return false; } })()) unlinkSync(link);
	symlinkSync(join(repo, f), link);
}
console.log(`Linked ${id} into ${target}.`);
console.log("Enable it in Obsidian: Settings → Community plugins → LLM Wiki Tools (reload Obsidian first).");

// Obsidian's official plugin lint rules (the community review is based on them).
// Run from the project root: `npm run lint` (it also checks manifest.json, package.json, LICENSE).
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "version-bump.mjs", "scripts/**", "demo-vault/**", "vitest.config.*"]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.*"],
				},
			},
		},
	},
	{
		// Tests are not shipped; they inspect parsed YAML (any) freely.
		files: ["tests/**/*.ts"],
		rules: {
			"@typescript-eslint/no-unsafe-assignment": "off",
			"@typescript-eslint/no-unsafe-member-access": "off",
			"@typescript-eslint/no-unsafe-return": "off",
		},
	},
]);

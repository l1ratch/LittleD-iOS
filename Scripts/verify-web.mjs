// Verifies that the vendored web engine is complete and offline-ready.
//
// Run with: node Scripts/verify-web.mjs
import { readdir, readFile, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const web = path.join(root, "Resources", "Web");
const failures = [];
const fail = (message) => failures.push(message);

async function exists(file) {
  try {
    const info = await stat(file);
    return info.isFile();
  } catch {
    return false;
  }
}

// 1. Every runtime file must be present and non-trivial.
const requiredFiles = [
  "template.html",
  "renderer.js",
  "css/base.css",
  "css/theme-notion.css",
  "css/theme-github.css",
  "vendor/markdown-it.min.js",
  "vendor/highlight.min.js",
  "vendor/dompurify.min.js",
  "vendor/katex/katex.min.js",
  "vendor/katex/katex.min.css"
];
for (const relative of requiredFiles) {
  const file = path.join(web, relative);
  if (!(await exists(file))) {
    fail(`missing ${relative}`);
    continue;
  }
  const info = await stat(file);
  if (info.size < 500) fail(`${relative} looks empty (${info.size} bytes)`);
}

// 2. renderer.js must parse as JavaScript.
try {
  execFileSync(process.execPath, ["--check", path.join(web, "renderer.js")], { stdio: "pipe" });
} catch (error) {
  fail(`renderer.js does not parse:\n${error.stderr?.toString() ?? error.message}`);
}

// 3. Every local href/src in the template must resolve.
const template = await readFile(path.join(web, "template.html"), "utf8");
const references = [...template.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
for (const reference of references) {
  if (/^(?:https?:|data:|#|mailto:)/.test(reference)) continue;
  if (!(await exists(path.join(web, reference)))) fail(`template references missing ${reference}`);
}

// 4. KaTeX: only woff2 fonts, and every stylesheet reference resolves.
const katexCss = await readFile(path.join(web, "vendor", "katex", "katex.min.css"), "utf8");
const fontReferences = [...katexCss.matchAll(/url\((fonts\/[^)]+)\)/g)].map((match) => match[1]);
if (fontReferences.length === 0) fail("katex.min.css has no font references");
for (const reference of new Set(fontReferences)) {
  if (!reference.endsWith(".woff2")) fail(`katex.min.css references a non-woff2 font: ${reference}`);
  if (!(await exists(path.join(web, "vendor", "katex", reference)))) {
    fail(`katex.min.css references missing ${reference}`);
  }
}

const fontDirectory = path.join(web, "vendor", "katex", "fonts");
const fontFiles = await readdir(fontDirectory);
for (const file of fontFiles) {
  if (!file.endsWith(".woff2")) fail(`unexpected font format in vendor/katex/fonts: ${file}`);
}
if (fontFiles.length !== new Set(fontReferences).size) {
  fail(`katex font count mismatch: ${fontFiles.length} files, ${new Set(fontReferences).size} references`);
}

// 5. Every CSS custom property used without a fallback must be defined.
const cssFiles = ["css/base.css", "css/theme-notion.css", "css/theme-github.css"];
const cssDefinitions = new Set();
const cssUsages = [];
for (const relative of cssFiles) {
  const css = await readFile(path.join(web, relative), "utf8");
  for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:/gi)) cssDefinitions.add(match[1]);
  for (const match of css.matchAll(/var\(\s*(--[a-z0-9-]+)\s*([,)])/gi)) {
    if (match[2] === ")") cssUsages.push({ file: relative, name: match[1] });
  }
}
for (const usage of cssUsages) {
  if (!cssDefinitions.has(usage.name)) fail(`${usage.file} uses undefined ${usage.name}`);
}

// 6. The renderer must expose the contract the native layer calls.
const renderer = await readFile(path.join(web, "renderer.js"), "utf8");
for (const symbol of [
  "render:",
  "renderJSON:",
  "setTheme:",
  "setScheme:",
  "setFontScale:",
  "applySettings:",
  "getHeadings:",
  "getActiveHeadingId:",
  "scrollToHeading:"
]) {
  if (!renderer.includes(symbol)) fail(`renderer.js is missing the ${symbol} entry point`);
}

if (failures.length > 0) {
  console.error("Web engine verification failed:");
  for (const message of failures) console.error(`  - ${message}`);
  process.exit(1);
}

console.log("Web engine verification passed.");
console.log(`  KaTeX fonts: ${fontFiles.length} woff2`);
console.log(`  template references: ${references.length}`);

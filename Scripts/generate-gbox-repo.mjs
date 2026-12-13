// Generates the GBox app source (App Source JSON) for LittleD from GitHub Releases.
//
//   node Scripts/generate-gbox-repo.mjs             # rebuild docs/gbox-repo.json
//   node Scripts/generate-gbox-repo.mjs --dry-run   # print the source, write nothing
//   node Scripts/generate-gbox-repo.mjs --check     # validate the committed source offline
//
// The format follows GBoxApp/GBoxSource (source version 1.1.2). GBox loads a
// source by public URL, so the JSON and the app icon live in docs/ and are
// served through raw.githubusercontent.com. release.yml runs this script after
// every GitHub Release and commits the result back to main with [skip ci].
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const SOURCE_VERSION = "1.1.2";
export const OUTPUT_FILE = "docs/gbox-repo.json";
export const ICON_FILE = "docs/gbox-icon.png";
export const APP_ICON_SOURCE =
  "LittleD/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png";
export const DEFAULT_REPO = "l1ratch/LittleD-iOS";
export const DEFAULT_BRANCH = "main";
export const APP_CATEGORIES = ["Чтение", "Утилиты"];

const APP_TYPES = new Set(["SHAREING", "SELF_SIGN", "ENT_SIGN", "LINK"]);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{4}$/;
const PNG_SIGNATURE = "89504e470d0a1a0a";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** GBox expects `2019-11-23T11:00:00+0800`; releases come as ISO 8601 in UTC. */
export function formatGboxDate(iso) {
  const date = new Date(iso ?? "");
  if (Number.isNaN(date.getTime())) {
    throw new Error(`invalid release date "${iso}"`);
  }
  return `${date.toISOString().slice(0, 19)}+0000`;
}

/** `v1.0.0-beta.1` -> channel beta, ordinal 1; `v2.1` -> parts [2, 1, 0]. */
export function parseTag(raw) {
  const tag = String(raw ?? "").trim();
  const match = /^v(\d+(?:\.\d+){1,2})(?:-(beta|rc)\.(\d+))?$/.exec(tag);
  if (!match) return null;
  const parts = match[1].split(".").map(Number);
  while (parts.length < 3) parts.push(0);
  const channel = match[2] || "stable";
  return {
    tag,
    number: match[1],
    label: tag.slice(1),
    channel,
    ordinal: match[3] ? Number(match[3]) : 0,
    prerelease: channel !== "stable",
    parts
  };
}

function compareReleases(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left.tag.parts[index] !== right.tag.parts[index]) {
      return left.tag.parts[index] - right.tag.parts[index];
    }
  }
  return left.tag.ordinal - right.tag.ordinal;
}

/** Prefers `LittleD-<version>.ipa`, falls back to any `.ipa` asset. */
export function pickIpa(release) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const ipas = assets.filter((asset) => /\.ipa$/i.test(asset?.name || ""));
  return ipas.find((asset) => /^LittleD-[^/]+\.ipa$/i.test(asset.name)) || ipas[0] || null;
}

/**
 * Picks the newest published release per channel. Drafts and releases without
 * an `.ipa` asset are skipped, so a half-finished upload never reaches GBox.
 */
export function selectReleases(releases) {
  const selected = { stable: null, beta: null };
  for (const release of Array.isArray(releases) ? releases : []) {
    if (!release || release.draft) continue;
    const tag = parseTag(release.tag_name);
    const asset = pickIpa(release);
    if (!tag || !asset) continue;
    const channel = tag.channel === "stable" ? "stable" : "beta";
    const candidate = { release, tag, asset };
    if (!selected[channel] || compareReleases(candidate, selected[channel]) > 0) {
      selected[channel] = candidate;
    }
  }
  return selected;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const megabytes = bytes / (1024 * 1024);
  const size = megabytes >= 10 ? megabytes.toFixed(0) : megabytes.toFixed(1);
  return `${size.replace(".", ",")} МБ`;
}

function rawUrl(repo, branch, file) {
  return `https://raw.githubusercontent.com/${repo}/${branch}/${file.split(path.sep).join("/")}`;
}

function entryDescription(beta, size) {
  const suffix = size ? ` ${formatBytes(size)}.` : "";
  return beta
    ? `Предварительная сборка LittleD: офлайн-читалка Markdown, Quarto и HTML. iOS 26+.${suffix}`
    : `Офлайн-читалка Markdown, Quarto и HTML с Liquid Glass. iOS 26+.${suffix}`;
}

function buildEntry({ release, tag, asset }, { repo, iconUrl }) {
  const beta = tag.channel !== "stable";
  const packageUrl =
    asset.browser_download_url ||
    `https://github.com/${repo}/releases/download/${release.tag_name}/${asset.name}`;
  return {
    appType: "SELF_SIGN",
    appCateIndex: 0,
    appUpdateTime: formatGboxDate(release.published_at),
    appName: beta ? "LittleD Beta" : "LittleD",
    appVersion: tag.label,
    appImage: iconUrl,
    appPackage: packageUrl,
    appDescription: entryDescription(beta, asset.size)
  };
}

/** Builds the whole source document from GitHub Releases payloads. */
export function buildSource({ repo = DEFAULT_REPO, branch = DEFAULT_BRANCH, releases }) {
  const selection = selectReleases(releases);
  const chosen = [selection.stable, selection.beta].filter(Boolean);
  if (chosen.length === 0) {
    throw new Error("no published release with an .ipa asset");
  }

  const iconUrl = rawUrl(repo, branch, ICON_FILE);
  const entries = chosen.map((item) => buildEntry(item, { repo, iconUrl }));
  const newest = chosen
    .map((item) => item.release.published_at)
    .filter(Boolean)
    .sort()
    .pop();

  return {
    version: SOURCE_VERSION,
    sourceName: "LittleD",
    sourceAuthor: "l1ratch",
    sourceLinkTitle: "GitHub",
    sourceLinkUrl: `https://github.com/${repo}`,
    sourceImage: iconUrl,
    sourceUpdateTime: formatGboxDate(newest),
    sourceDescription:
      "Офлайн-читалка Markdown, Quarto и HTML для iOS 26: Liquid Glass, темы Notion и GitHub, KaTeX, содержание и подсветка кода.",
    appCategories: [...APP_CATEGORIES],
    appRepositories: entries
  };
}

/** Returns a list of human-readable problems; an empty list means valid. */
export function validateSource(
  source,
  { repo = DEFAULT_REPO, branch = DEFAULT_BRANCH, requireIcon = false, base = root } = {}
) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return ["source is not a JSON object"];
  }

  const problems = [];
  const isHttps = (value) => typeof value === "string" && /^https:\/\/\S+$/.test(value);

  if (source.version !== SOURCE_VERSION) {
    problems.push(`version must be "${SOURCE_VERSION}", got ${JSON.stringify(source.version)}`);
  }
  for (const key of ["sourceName", "sourceAuthor", "sourceLinkTitle", "sourceDescription"]) {
    if (typeof source[key] !== "string" || !source[key].trim()) {
      problems.push(`${key} must be a non-empty string`);
    }
  }
  for (const key of ["sourceLinkUrl", "sourceImage"]) {
    if (!isHttps(source[key])) problems.push(`${key} must be an https URL`);
  }
  if (!DATE_PATTERN.test(source.sourceUpdateTime || "")) {
    problems.push(`sourceUpdateTime must look like 2019-11-23T11:00:00+0800`);
  }

  const categories = source.appCategories;
  if (!Array.isArray(categories) || categories.length === 0) {
    problems.push("appCategories must be a non-empty array");
  } else if (categories.some((item) => typeof item !== "string" || !item.trim())) {
    problems.push("appCategories must contain non-empty strings");
  }

  const entries = source.appRepositories;
  if (!Array.isArray(entries) || entries.length === 0) {
    problems.push("appRepositories must be a non-empty array");
    return problems;
  }

  entries.forEach((entry, index) => {
    const where = `appRepositories[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`${where} is not an object`);
      return;
    }
    if (!APP_TYPES.has(entry.appType)) {
      problems.push(`${where}.appType must be one of ${[...APP_TYPES].join(", ")}`);
    }
    if (
      !Number.isInteger(entry.appCateIndex) ||
      !Array.isArray(categories) ||
      entry.appCateIndex < 0 ||
      entry.appCateIndex >= categories.length
    ) {
      problems.push(`${where}.appCateIndex must index appCategories`);
    }
    if (!DATE_PATTERN.test(entry.appUpdateTime || "")) {
      problems.push(`${where}.appUpdateTime must look like 2019-11-23T08:00:00+0800`);
    }
    for (const key of ["appName", "appVersion", "appDescription"]) {
      if (typeof entry[key] !== "string" || !entry[key].trim()) {
        problems.push(`${where}.${key} must be a non-empty string`);
      }
    }
    const expectedPrefix = `https://raw.githubusercontent.com/${repo}/${branch}/`;
    if (!isHttps(entry.appImage)) {
      problems.push(`${where}.appImage must be an https URL`);
    } else if (!entry.appImage.startsWith(expectedPrefix)) {
      problems.push(`${where}.appImage must be served from ${expectedPrefix}`);
    }
    if (!isHttps(entry.appPackage) || !/\.ipa$/i.test(entry.appPackage)) {
      problems.push(`${where}.appPackage must be an https URL to an .ipa file`);
    }
  });

  const names = entries.map((entry) => entry?.appName).filter(Boolean);
  if (new Set(names).size !== names.length) {
    problems.push("appName values must be unique");
  }

  const times = entries
    .map((entry) => entry?.appUpdateTime)
    .filter((value) => DATE_PATTERN.test(value || ""))
    .sort();
  if (times.length > 0 && times[times.length - 1] !== source.sourceUpdateTime) {
    problems.push(`sourceUpdateTime must be the newest appUpdateTime (${times[times.length - 1]})`);
  }

  if (requireIcon) {
    if (!source.sourceImage.endsWith(ICON_FILE)) {
      problems.push(`sourceImage must point at ${ICON_FILE}`);
    }
    const iconPath = path.join(base, ICON_FILE);
    if (!existsSync(iconPath)) {
      problems.push(`${ICON_FILE} is missing`);
    } else {
      if (statSync(iconPath).size < 1024) problems.push(`${ICON_FILE} is too small`);
      const head = readFileSync(iconPath).subarray(0, 8).toString("hex");
      if (head !== PNG_SIGNATURE) problems.push(`${ICON_FILE} is not a PNG file`);
    }
  }

  return problems;
}

async function fetchReleases(repo) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "LittleD-gbox-source",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    }
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} ${response.statusText}`);
  }
  const payload = await response.json();
  if (!Array.isArray(payload)) throw new Error("unexpected GitHub API payload");
  return payload;
}

function syntheticRelease({ repo, tag, version, build, prerelease }) {
  const parsed = parseTag(tag);
  if (!parsed) throw new Error(`invalid tag "${tag}"`);
  const number = version || parsed.number;
  const isPrerelease =
    prerelease === undefined || prerelease === null
      ? parsed.prerelease
      : String(prerelease) === "true";
  return {
    tag_name: parsed.tag,
    name: `LittleD ${number}${build ? ` (${build})` : ""}`,
    draft: false,
    prerelease: isPrerelease,
    published_at: new Date().toISOString(),
    assets: [
      {
        name: `LittleD-${number}.ipa`,
        size: 0,
        browser_download_url: `https://github.com/${repo}/releases/download/${parsed.tag}/LittleD-${number}.ipa`
      }
    ]
  };
}

async function loadReleases(options) {
  if (options.fromJson) {
    const payload = JSON.parse(readFileSync(path.join(root, options.fromJson), "utf8"));
    const releases = Array.isArray(payload) ? payload : payload.releases;
    if (!Array.isArray(releases)) throw new Error(`${options.fromJson} holds no releases array`);
    return releases;
  }
  try {
    return await fetchReleases(options.repo);
  } catch (error) {
    if (!options.tag) throw error;
    console.warn(`generate-gbox-repo: GitHub API unavailable (${error.message}); using --tag`);
    return [syntheticRelease(options)];
  }
}

function copyIcon() {
  const from = path.join(root, APP_ICON_SOURCE);
  const to = path.join(root, ICON_FILE);
  if (!existsSync(from)) {
    console.warn(`generate-gbox-repo: app icon not found at ${APP_ICON_SOURCE}`);
    return false;
  }
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(from, to);
  return true;
}

function serialise(source) {
  return `${JSON.stringify(source, null, 2)}\n`;
}

function checkSource(options) {
  const file = path.join(root, options.output);
  if (!existsSync(file)) {
    console.error(`generate-gbox-repo: ${options.output} is missing`);
    process.exit(1);
  }
  let source;
  try {
    source = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    console.error(`generate-gbox-repo: ${options.output} is not valid JSON (${error.message})`);
    process.exit(1);
  }
  const problems = validateSource(source, {
    repo: options.repo,
    branch: options.branch,
    requireIcon: options.requireIcon
  });
  if (problems.length > 0) {
    console.error(`generate-gbox-repo: ${options.output} is invalid:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  const apps = source.appRepositories
    .map((entry) => `${entry.appName} ${entry.appVersion}`)
    .join(", ");
  console.log(
    `generate-gbox-repo: ${options.output} OK - ${source.appRepositories.length} app(s): ${apps}`
  );
}

async function generate(options) {
  const releases = await loadReleases(options);
  const source = buildSource({ repo: options.repo, branch: options.branch, releases });

  if (options.dryRun) {
    process.stdout.write(serialise(source));
    return;
  }

  const iconCopied = copyIcon();
  const problems = validateSource(source, {
    repo: options.repo,
    branch: options.branch,
    requireIcon: iconCopied
  });
  if (problems.length > 0) {
    console.error("generate-gbox-repo: generated source is invalid:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  const file = path.join(root, options.output);
  mkdirSync(path.dirname(file), { recursive: true });
  const text = serialise(source);
  const previous = existsSync(file) ? readFileSync(file, "utf8") : null;
  writeFileSync(file, text, "utf8");

  const apps = source.appRepositories
    .map((entry) => `${entry.appName} ${entry.appVersion}`)
    .join(", ");
  console.log(
    `generate-gbox-repo: ${options.output} ${previous === text ? "unchanged" : "written"} - ${apps}`
  );
  console.log(`generate-gbox-repo: updated ${source.sourceUpdateTime}`);
}

function parseArguments(argv) {
  const options = {
    repo: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
    branch: DEFAULT_BRANCH,
    output: OUTPUT_FILE,
    tag: null,
    version: null,
    build: null,
    prerelease: null,
    fromJson: null,
    check: false,
    dryRun: false,
    requireIcon: false,
    help: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const [flag, inline] = argument.includes("=") ? argument.split(/=(.*)/s) : [argument, null];
    const take = () => (inline !== null ? inline : argv[++index]);
    switch (flag) {
      case "--repo":
        options.repo = take();
        break;
      case "--branch":
        options.branch = take();
        break;
      case "--output":
        options.output = take();
        break;
      case "--tag":
        options.tag = take();
        break;
      case "--version":
        options.version = take();
        break;
      case "--build":
        options.build = take();
        break;
      case "--prerelease":
        options.prerelease = take();
        break;
      case "--from-json":
        options.fromJson = take();
        break;
      case "--check":
        options.check = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--require-icon":
        options.requireIcon = true;
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        throw new Error(`unknown argument "${argument}"`);
    }
  }
  return options;
}

function printUsage() {
  console.log(`Usage: node Scripts/generate-gbox-repo.mjs [options]

  --check               validate the committed source and exit
  --require-icon        with --check, also require ${ICON_FILE}
  --dry-run             print the source instead of writing it
  --tag <tag>           fall back to this release when the GitHub API fails
  --version <version>   MARKETING_VERSION for the fallback release
  --repo <owner/name>   repository slug (default ${DEFAULT_REPO})
  --branch <branch>     raw branch for the icon URL (default ${DEFAULT_BRANCH})
  --output <path>       source file (default ${OUTPUT_FILE})
  --from-json <path>    read a GitHub releases payload instead of the API`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isMain =
  invokedPath &&
  (process.platform === "win32"
    ? invokedPath.toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : invokedPath === fileURLToPath(import.meta.url));

if (isMain) {
  try {
    const options = parseArguments(process.argv.slice(2));
    if (options.help) printUsage();
    else if (options.check) checkSource(options);
    else await generate(options);
  } catch (error) {
    console.error(`generate-gbox-repo: ${error.message}`);
    process.exit(1);
  }
}

// Tests for the GBox source generator.
//
//   node Scripts/test-gbox-repo.mjs
//
// Runs without network: releases are built by hand and fed straight into the
// pure functions, so the checks work on Linux CI and on a Windows dev box.
import assert from "node:assert/strict";
import {
  buildSource,
  formatBytes,
  formatGboxDate,
  parseTag,
  selectReleases,
  validateSource
} from "./generate-gbox-repo.mjs";

let failures = 0;
function test(name, body) {
  try {
    body();
    console.log(`ok ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`not ok ${name}\n  ${error.message}`);
  }
}

function release(tag, options = {}) {
  const {
    prerelease = tag.includes("-"),
    published = "2026-12-13T11:12:04Z",
    size = 1107885,
    draft = false,
    assets = null
  } = options;
  const label = tag.slice(1);
  const version = label.split("-")[0];
  return {
    tag_name: tag,
    name: `LittleD ${version}`,
    draft,
    prerelease,
    published_at: published,
    assets:
      assets ??
      [
        {
          name: `LittleD-${version}.ipa`,
          size,
          browser_download_url: `https://github.com/l1ratch/LittleD-iOS/releases/download/${tag}/LittleD-${version}.ipa`
        }
      ]
  };
}

test("parseTag reads stable and beta tags", () => {
  const beta = parseTag("v1.0.0-beta.1");
  assert.deepEqual(beta.parts, [1, 0, 0]);
  assert.equal(beta.channel, "beta");
  assert.equal(beta.ordinal, 1);
  assert.equal(beta.prerelease, true);
  assert.equal(beta.label, "1.0.0-beta.1");

  const stable = parseTag("v2.1");
  assert.deepEqual(stable.parts, [2, 1, 0]);
  assert.equal(stable.channel, "stable");
  assert.equal(stable.prerelease, false);
});

test("parseTag rejects tags the release pipeline rejects", () => {
  for (const tag of ["1.0.0", "v1", "v1.0.0-alpha.1", "latest", ""]) {
    assert.equal(parseTag(tag), null, `${tag} should not parse`);
  }
});

test("formatGboxDate converts ISO to the GBox offset format", () => {
  assert.equal(formatGboxDate("2026-12-13T11:12:04Z"), "2026-12-13T11:12:04+0000");
  assert.throws(() => formatGboxDate("not a date"));
});

test("formatBytes prints megabytes with a Russian decimal comma", () => {
  assert.equal(formatBytes(1107885), "1,1 МБ");
  assert.equal(formatBytes(0), "");
});

test("selectReleases keeps the newest ipa release per channel", () => {
  const selection = selectReleases([
    release("v1.0.0-beta.1"),
    release("v0.9.0", { prerelease: false, published: "2026-11-01T10:00:00Z" }),
    release("v1.0.0", { prerelease: false, published: "2026-12-14T10:00:00Z" }),
    release("v1.0.0-beta.10", { published: "2026-12-15T10:00:00Z" })
  ]);
  assert.equal(selection.stable.tag.tag, "v1.0.0");
  assert.equal(selection.beta.tag.tag, "v1.0.0-beta.10");
});

test("selectReleases ignores drafts and releases without an ipa", () => {
  const selection = selectReleases([
    release("v1.0.0", { draft: true }),
    release("v0.9.0", { assets: [{ name: "notes.txt", size: 10 }] }),
    release("v0.8.0-beta.2", { prerelease: true, assets: [] })
  ]);
  assert.equal(selection.stable, null);
  assert.equal(selection.beta, null);
});

test("buildSource emits one entry per channel and passes validation", () => {
  const source = buildSource({
    releases: [release("v1.0.0-beta.1"), release("v1.0.0", { published: "2026-12-14T09:00:00Z" })]
  });

  assert.equal(source.version, "1.1.2");
  assert.equal(source.sourceName, "LittleD");
  assert.equal(source.appCategories[0], "Чтение");
  assert.equal(source.appRepositories.length, 2);
  assert.deepEqual(
    source.appRepositories.map((entry) => entry.appName),
    ["LittleD", "LittleD Beta"]
  );
  assert.deepEqual(
    source.appRepositories.map((entry) => entry.appType),
    ["SELF_SIGN", "SELF_SIGN"]
  );
  assert.equal(source.appRepositories[0].appVersion, "1.0.0");
  assert.equal(source.appRepositories[1].appVersion, "1.0.0-beta.1");
  assert.equal(source.sourceUpdateTime, "2026-12-14T09:00:00+0000");
  assert.equal(source.sourceImage, "https://raw.githubusercontent.com/l1ratch/LittleD-iOS/main/docs/gbox-icon.png");
  assert.deepEqual(validateSource(source), []);
});

test("buildSource links the ipa asset and the size in the description", () => {
  const source = buildSource({ releases: [release("v1.0.0-beta.1")] });
  const [entry] = source.appRepositories;
  assert.equal(
    entry.appPackage,
    "https://github.com/l1ratch/LittleD-iOS/releases/download/v1.0.0-beta.1/LittleD-1.0.0.ipa"
  );
  assert.match(entry.appDescription, /1,1 МБ/);
  assert.match(entry.appDescription, /Предварительная сборка/);
  assert.equal(source.sourceUpdateTime, "2026-12-13T11:12:04+0000");
});

test("buildSource honours a different repo and branch", () => {
  const source = buildSource({
    repo: "someone/LittleD",
    branch: "gh-pages",
    releases: [release("v1.0.0", { prerelease: false })]
  });
  const [entry] = source.appRepositories;
  assert.equal(
    entry.appImage,
    "https://raw.githubusercontent.com/someone/LittleD/gh-pages/docs/gbox-icon.png"
  );
  assert.equal(entry.appPackage, "https://github.com/l1ratch/LittleD-iOS/releases/download/v1.0.0/LittleD-1.0.0.ipa");
  assert.equal(validateSource(source, { repo: "someone/LittleD", branch: "gh-pages" }).length, 0);
});

test("buildSource fails when nothing was released yet", () => {
  assert.throws(() => buildSource({ releases: [] }), /no published release/);
});

test("validateSource reports broken entries", () => {
  const source = buildSource({ releases: [release("v1.0.0", { prerelease: false })] });
  const broken = structuredClone(source);
  broken.sourceUpdateTime = "2026-12-13T11:12:04+0300";
  broken.appCategories = [];
  broken.appRepositories[0].appPackage = "http://example.com/app.zip";
  broken.appRepositories[0].appImage = "https://example.com/icon.png";
  broken.appRepositories[0].appCateIndex = 3;
  const problems = validateSource(broken).join("\n");
  for (const expected of [
    "sourceUpdateTime",
    "appCategories",
    ".appPackage",
    ".appImage",
    ".appCateIndex"
  ]) {
    assert.match(problems, new RegExp(expected.replace(".", "\\.")));
  }
});

if (failures > 0) {
  console.error(`\n${failures} GBox source check(s) failed`);
  process.exit(1);
}
console.log("\ngbox source: all checks passed");

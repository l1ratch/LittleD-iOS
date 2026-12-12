// Resolves a release tag into Xcode version settings.
//
//   node Scripts/versioning.mjs resolve --tag v1.2.3
//
// Outputs version, build, channel and prerelease to stdout and, inside GitHub
// Actions, to $GITHUB_OUTPUT. The numeric version is used for
// MARKETING_VERSION; the monotonic build id for CURRENT_PROJECT_VERSION.
import { appendFileSync } from "node:fs";
import process from "node:process";

function fail(message) {
  console.error(`versioning: ${message}`);
  process.exit(1);
}

const argv = process.argv.slice(2);
const command = argv[0] || "resolve";
if (command !== "resolve") fail(`unknown command "${command}"`);

let tag = null;
let buildOverride = null;
for (let index = 1; index < argv.length; index += 1) {
  const argument = argv[index];
  if (argument === "--tag") tag = argv[++index];
  else if (argument.startsWith("--tag=")) tag = argument.slice("--tag=".length);
  else if (argument === "--build") buildOverride = argv[++index];
  else if (argument.startsWith("--build=")) buildOverride = argument.slice("--build=".length);
}

if (!tag) fail("pass --tag v1.2.3 (or v1.2.3-beta.1)");

const match = /^v(\d+(?:\.\d+){1,2})(?:-(beta|rc)\.(\d+))?$/.exec(tag.trim());
if (!match) {
  fail(`invalid tag "${tag}". Expected v1.0, v1.0.0, v1.0.0-beta.1 or v1.0.0-rc.1`);
}

const version = match[1];
const channel = match[2] || "stable";
const prerelease = channel === "stable" ? "false" : "true";
const build =
  buildOverride ||
  process.env.CURRENT_PROJECT_VERSION ||
  process.env.GITHUB_RUN_NUMBER ||
  String(Math.floor(Date.now() / 1000));

if (!/^\d+$/.test(build)) fail(`build number must be an integer, got "${build}"`);

const outputs = { tag, version, build, channel, prerelease };
const outputFile = process.env.GITHUB_OUTPUT;
if (outputFile) {
  appendFileSync(
    outputFile,
    Object.entries(outputs)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n") + "\n",
    "utf8"
  );
}

console.log(JSON.stringify(outputs, null, 2));

// Structural validation for the generated project.pbxproj.
//
// Parses the old-style ASCII property list and verifies that every reference
// resolves, every build phase is wired to the target and every file reference
// points at a file that exists. Run with:
//   node Scripts/validate-project.mjs
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pbxPath = path.join(root, "LittleD.xcodeproj/project.pbxproj");
const APP_NAME = "LittleD";
const TESTS_NAME = "LittleDTests";
const UI_TESTS_NAME = "LittleDUITests";

function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      i = end === -1 ? source.length : end;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ("{}()=;,".includes(ch)) {
      tokens.push(ch);
      i += 1;
      continue;
    }
    if (ch === '"') {
      let out = "";
      let j = i + 1;
      while (j < source.length && source[j] !== '"') {
        if (source[j] === "\\") {
          const next = source[j + 1];
          out += next === "n" ? "\n" : next === "t" ? "\t" : next;
          j += 2;
          continue;
        }
        out += source[j];
        j += 1;
      }
      tokens.push({ str: out });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < source.length && !/[\s{}()=;,"]/.test(source[j])) j += 1;
    tokens.push({ str: source.slice(i, j) });
    i = j;
  }
  return tokens;
}

function parse(tokens) {
  let pos = 0;

  const peek = () => tokens[pos];
  const text = (token) => (typeof token === "string" ? token : token.str);

  function value() {
    const token = peek();
    if (token === "{") return dict();
    if (token === "(") return array();
    pos += 1;
    return text(token);
  }

  function dict() {
    pos += 1;
    const result = {};
    while (peek() !== "}") {
      const key = text(tokens[pos]);
      pos += 1;
      if (peek() === "=") pos += 1;
      result[key] = value();
      if (peek() === ";") pos += 1;
    }
    pos += 1;
    return result;
  }

  function array() {
    pos += 1;
    const result = [];
    while (peek() !== ")") {
      if (peek() === ",") {
        pos += 1;
        continue;
      }
      result.push(value());
    }
    pos += 1;
    return result;
  }

  return value();
}

const source = await readFile(pbxPath, "utf8");
const previousAppName = ["Lite", "Reader"].join("");
if (source.includes(previousAppName)) {
  fail(`project.pbxproj still mentions the previous app name (${previousAppName})`);
}
const plist = parse(tokenize(source));
const objects = plist.objects;

const failures = [];
const fail = (message) => failures.push(message);

if (!plist.rootObject) fail("rootObject is missing");
if (plist.objectVersion !== "56") fail(`unexpected objectVersion ${plist.objectVersion}`);

const ids = Object.keys(objects);
if (ids.length === 0) fail("no objects parsed");

for (const [id, object] of Object.entries(objects)) {
  if (id.length !== 24 || !/^[0-9A-F]{24}$/.test(id)) fail(`bad object id: ${id}`);
  if (!object.isa) fail(`${id} has no isa`);
}

const project = objects[plist.rootObject];
if (!project || project.isa !== "PBXProject") fail("rootObject is not a PBXProject");

const targets = project?.targets?.map((id) => objects[id]) ?? [];
const target = targets.find((object) => object?.productType === "com.apple.product-type.application");
const testTarget = targets.find((object) => object?.productType === "com.apple.product-type.bundle.unit-test");
const uiTestTarget = targets.find((object) => object?.productType === "com.apple.product-type.bundle.ui-testing");
if (!target) fail("no application target");
if (!testTarget) fail("no unit test target");
if (!uiTestTarget) fail("no UI test target");
if (testTarget && testTarget.name !== TESTS_NAME) fail(`unexpected test target name ${testTarget.name}`);
if (uiTestTarget && uiTestTarget.name !== UI_TESTS_NAME) fail(`unexpected UI test target name ${uiTestTarget.name}`);
if (target?.productType !== "com.apple.product-type.application") fail("unexpected product type");
if (target?.productReference && !objects[target.productReference]) fail("target productReference is dangling");
if (testTarget?.productReference && !objects[testTarget.productReference]) fail("test productReference is dangling");
if (uiTestTarget?.productReference && !objects[uiTestTarget.productReference])
  fail("UI test productReference is dangling");
if (target?.buildConfigurationList && !objects[target.buildConfigurationList]) fail("target config list is dangling");
if (testTarget?.buildConfigurationList && !objects[testTarget.buildConfigurationList])
  fail("test config list is dangling");
if (uiTestTarget?.buildConfigurationList && !objects[uiTestTarget.buildConfigurationList])
  fail("UI test config list is dangling");
if (project?.buildConfigurationList && !objects[project.buildConfigurationList]) fail("project config list is dangling");
if (project?.mainGroup && !objects[project.mainGroup]) fail("mainGroup is dangling");
if (project?.productRefGroup && !objects[project.productRefGroup]) fail("productRefGroup is dangling");

// The app must depend on nothing; each test bundle must depend on the app so
// TEST_HOST / TEST_TARGET_NAME resolve before tests run.
function validateTestDependency(testTargetObject, label) {
  let found = null;
  for (const dependencyID of testTargetObject?.dependencies ?? []) {
    const dependency = objects[dependencyID];
    if (!dependency) {
      fail(`${label} references missing dependency ${dependencyID}`);
      continue;
    }
    found = dependency;
    if (dependency.isa !== "PBXTargetDependency") fail(`${label} has an unexpected dependency type`);
    if (dependency.target !== project?.targets?.find((id) => objects[id] === target)) {
      fail(`${label} dependency does not point at the app target`);
    }
    if (dependency.targetProxy && !objects[dependency.targetProxy])
      fail(`${label} dependency proxy is dangling`);
  }
  if (!found) fail(`${label} has no dependency on the app target`);
}
validateTestDependency(testTarget, "unit test target");
validateTestDependency(uiTestTarget, "UI test target");

const requiredPhases = ["PBXSourcesBuildPhase", "PBXResourcesBuildPhase", "PBXShellScriptBuildPhase"];
const phases = (target?.buildPhases ?? []).map((id) => objects[id]);
for (const isa of requiredPhases) {
  if (!phases.some((phase) => phase?.isa === isa)) fail(`missing ${isa}`);
}

const testPhases = (testTarget?.buildPhases ?? []).map((id) => objects[id]);
const uiTestPhases = (uiTestTarget?.buildPhases ?? []).map((id) => objects[id]);
for (const [label, testPhasesForTarget] of [
  ["test target", testPhases],
  ["UI test target", uiTestPhases]
]) {
  for (const isa of ["PBXSourcesBuildPhase", "PBXFrameworksBuildPhase"]) {
    if (!testPhasesForTarget.some((phase) => phase?.isa === isa)) fail(`${label} missing ${isa}`);
  }
  if ((testPhasesForTarget.find((phase) => phase?.isa === "PBXSourcesBuildPhase")?.files ?? []).length === 0) {
    fail(`${label} has no compiled test sources`);
  }
}

for (const phase of [...phases, ...testPhases, ...uiTestPhases]) {
  if (!phase) continue;
  for (const buildFileID of phase.files ?? []) {
    const buildFile = objects[buildFileID];
    if (!buildFile) {
      fail(`phase references missing build file ${buildFileID}`);
      continue;
    }
    if (buildFile.fileRef && !objects[buildFile.fileRef]) fail(`build file ${buildFileID} has a dangling fileRef`);
  }
}

// Every group child, and every configuration, must exist.
function walkGroup(id, seen = new Set()) {
  if (seen.has(id)) {
    fail(`group cycle at ${id}`);
    return;
  }
  seen.add(id);
  const group = objects[id];
  if (!group) return;
  for (const child of group.children ?? []) {
    if (!objects[child]) fail(`group ${id} has a dangling child ${child}`);
    else if (objects[child].isa === "PBXGroup") walkGroup(child, seen);
  }
}
walkGroup(project.mainGroup);

for (const listID of [
  project.buildConfigurationList,
  target?.buildConfigurationList,
  testTarget?.buildConfigurationList,
  uiTestTarget?.buildConfigurationList
]) {
  const list = objects[listID];
  if (!list) continue;
  for (const configID of list.buildConfigurations ?? []) {
    if (!objects[configID]) fail(`config list ${listID} has a dangling configuration`);
  }
}

// File references must point at real files (folder references included).
const diskEntries = new Set();
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    diskEntries.add(entry.name);
    if (entry.isDirectory() && !entry.name.endsWith(".xcassets")) {
      await scan(path.join(dir, entry.name));
    }
  }
}
await scan(path.join(root, APP_NAME));
await scan(path.join(root, TESTS_NAME));
await scan(path.join(root, UI_TESTS_NAME));

for (const object of Object.values(objects)) {
  if (object.isa !== "PBXFileReference") continue;
  if (object.sourceTree === "BUILT_PRODUCTS_DIR") continue;
  if (object.sourceTree === "SOURCE_ROOT") {
    const folder = path.join(root, object.path);
    try {
      await readdir(folder);
    } catch {
      fail(`folder reference does not exist: ${object.path}`);
    }
    continue;
  }
  if (!diskEntries.has(path.basename(object.path))) {
    fail(`file reference does not exist on disk: ${object.path}`);
  }
}

if (failures.length > 0) {
  console.error("Project validation failed:");
  for (const message of failures) console.error(`  - ${message}`);
  process.exit(1);
}

const counts = Object.values(objects).reduce((acc, object) => {
  acc[object.isa] = (acc[object.isa] ?? 0) + 1;
  return acc;
}, {});
console.log("Project validation passed.");
console.log(`  objects: ${ids.length}`);
console.log(`  ${JSON.stringify(counts)}`);

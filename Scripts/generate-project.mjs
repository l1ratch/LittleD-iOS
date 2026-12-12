// Generates LittleD.xcodeproj from the folder layout.
//
// The project is deliberately boring: one native iOS app target, one unit test
// target, a classic (objectVersion 56) pbxproj with explicit file references,
// and a "Copy Web Resources" script phase that preserves Resources/Web as Web/
// in the bundle.
//
// Run with: node Scripts/generate-project.mjs
import { readdir, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectDir = path.join(root, "LittleD.xcodeproj");
const sourceRoot = path.join(root, "LittleD");
const testsRoot = path.join(root, "LittleDTests");
const uiTestsRoot = path.join(root, "LittleDUITests");
const webFolder = path.join(root, "Resources", "Web");

const APP_NAME = "LittleD";
const BUNDLE_ID = "com.l1ratch.littled";
const TESTS_NAME = "LittleDTests";
const TESTS_BUNDLE_ID = `${BUNDLE_ID}.tests`;
const UI_TESTS_NAME = "LittleDUITests";
const UI_TESTS_BUNDLE_ID = `${BUNDLE_ID}.uitests`;

// Release workflows override these from the git tag before regenerating.
const MARKETING_VERSION = process.env.MARKETING_VERSION || "1.0";
const CURRENT_PROJECT_VERSION = process.env.CURRENT_PROJECT_VERSION || "1";

// MARK: identifiers

const usedIDs = new Set();
const idCache = new Map();
function uuid(seed) {
  if (idCache.has(seed)) return idCache.get(seed);
  let attempt = 0;
  for (;;) {
    const key = attempt === 0 ? seed : `${seed}#${attempt}`;
    const hex = createHash("sha1").update(key).digest("hex").toUpperCase();
    const candidate = `AB${hex.slice(0, 22)}`;
    if (!usedIDs.has(candidate)) {
      usedIDs.add(candidate);
      idCache.set(seed, candidate);
      return candidate;
    }
    attempt += 1;
  }
}

const serialize = (value) => {
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return `(\n${value.map((item) => `\t\t\t\t\t${serialize(item)},`).join("\n")}\n\t\t\t\t)`;
  }
  if (/^[A-Za-z0-9_./$]+$/.test(value) && value.length > 0) return value;
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
};

const settings = (entries) =>
  entries.map(([key, value]) => `\t\t\t\t${key} = ${serialize(value)};`).join("\n");

// MARK: collect the app target folder

const files = [];
function toRel(abs) {
  return path.relative(sourceRoot, abs).split(path.sep).join("/");
}
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".DS_Store" || entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.endsWith(".xcassets")) {
        files.push({ abs, rel: toRel(abs), kind: "assetcatalog" });
      } else {
        await walk(abs);
      }
    } else if (entry.name === "Info.plist") {
      files.push({ abs, rel: toRel(abs), kind: "plist" });
    } else {
      files.push({ abs, rel: toRel(abs), kind: path.extname(entry.name).slice(1) });
    }
  }
}
await walk(sourceRoot);

const swiftFiles = files.filter((f) => f.kind === "swift");
const assetCatalogs = files.filter((f) => f.kind === "assetcatalog");
const plists = files.filter((f) => f.kind === "plist");
if (swiftFiles.length === 0) throw new Error("No Swift sources found");
if (plists.length !== 1) throw new Error(`Expected one Info.plist, found ${plists.length}`);

// MARK: collect the unit test folder

const testFiles = [];
async function walkTests(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".DS_Store" || entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkTests(abs);
    } else if (entry.name.endsWith(".swift")) {
      testFiles.push({ abs, rel: path.relative(testsRoot, abs).split(path.sep).join("/") });
    }
  }
}
try {
  await walkTests(testsRoot);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (testFiles.length === 0) throw new Error("No Swift test sources found in LittleDTests");

// MARK: collect the UI test folder

const uiTestFiles = [];
async function walkUITests(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".DS_Store" || entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkUITests(abs);
    } else if (entry.name.endsWith(".swift")) {
      uiTestFiles.push({
        abs,
        rel: path.relative(uiTestsRoot, abs).split(path.sep).join("/")
      });
    }
  }
}
try {
  await walkUITests(uiTestsRoot);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (uiTestFiles.length === 0) throw new Error("No Swift UI test sources found in LittleDUITests");

// MARK: groups

function makeTree(entries) {
  const rootNode = { dirs: new Map(), files: [] };
  for (const entry of entries) {
    const parts = entry.rel.split("/");
    const fileName = parts.pop();
    let node = rootNode;
    for (const part of parts) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push({ ...entry, fileName });
  }
  return rootNode;
}

const tree = makeTree(files);
const groupDefs = [];
const fileRefDefs = [];

function emitNode(node, nodePath, parentPath) {
  const groupID = nodePath === "" ? uuid("group:root") : uuid(`group:${nodePath}`);
  const children = [];

  for (const [dirName, child] of [...node.dirs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const childPath = nodePath === "" ? dirName : `${nodePath}/${dirName}`;
    children.push(`${emitNode(child, childPath, nodePath)} /* ${dirName} */`);
  }

  const fileEntries = [...node.files].sort((a, b) => a.fileName.localeCompare(b.fileName));
  for (const entry of fileEntries) {
    const fileID = uuid(`file:${entry.rel}`);
    children.push(`${fileID} /* ${entry.fileName} */`);
    const type =
      entry.kind === "swift"
        ? "sourcecode.swift"
        : entry.kind === "assetcatalog"
          ? "folder.assetcatalog"
          : entry.kind === "plist"
            ? "text.plist.xml"
            : "file";
    fileRefDefs.push(
      `\t\t${fileID} /* ${entry.fileName} */ = {isa = PBXFileReference; lastKnownFileType = ${type}; path = ${serialize(
        entry.fileName
      )}; sourceTree = "<group>"; };`
    );
  }

  if (nodePath === "") {
    groupDefs.push(
      [
        `\t\t${groupID} /* ${APP_NAME} */ = {isa = PBXGroup;`,
        `\t\t\tchildren = (\n${children.map((c) => `\t\t\t\t${c},`).join("\n")}\n\t\t\t);`,
        `\t\t\tpath = ${APP_NAME};`,
        `\t\t\tsourceTree = "<group>";`,
        "\t\t};",
      ].join("\n")
    );
  } else {
    const name = path.posix.basename(nodePath);
    groupDefs.push(
      [
        `\t\t${groupID} /* ${name} */ = {isa = PBXGroup;`,
        `\t\t\tchildren = (\n${children.map((c) => `\t\t\t\t${c},`).join("\n")}\n\t\t\t);`,
        `\t\t\tpath = ${serialize(name)};`,
        `\t\t\tsourceTree = "<group>";`,
        "\t\t};",
      ].join("\n")
    );
  }
  return groupID;
}

const rootGroupID = emitNode(tree, "", "");

// Test sources live in a flat group rooted at LittleDTests.
const testsGroupID = uuid("group:tests");
const testFileRefs = [];
const testGroupChildren = [];
for (const file of testFiles) {
  const fileID = uuid(`test-file:${file.rel}`);
  testFileRefs.push(
    `\t\t${fileID} /* ${path.posix.basename(file.rel)} */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = ${serialize(
      file.rel
    )}; sourceTree = "<group>"; };`
  );
  testGroupChildren.push(`\t\t\t\t${fileID} /* ${path.posix.basename(file.rel)} */,`);
}
groupDefs.push(
  [
    `\t\t${testsGroupID} /* ${TESTS_NAME} */ = {isa = PBXGroup;`,
    `\t\t\tchildren = (\n${testGroupChildren.join("\n")}\n\t\t\t);`,
    `\t\t\tpath = ${TESTS_NAME};`,
    `\t\t\tsourceTree = "<group>";`,
    "\t\t};",
  ].join("\n")
);

// UI test sources live in a flat group rooted at LittleDUITests.
const uiTestsGroupID = uuid("group:uitests");
const uiTestFileRefs = [];
const uiTestGroupChildren = [];
for (const file of uiTestFiles) {
  const fileID = uuid(`uitest-file:${file.rel}`);
  uiTestFileRefs.push(
    `\t\t${fileID} /* ${path.posix.basename(file.rel)} */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = ${serialize(
      file.rel
    )}; sourceTree = "<group>"; };`
  );
  uiTestGroupChildren.push(`\t\t\t\t${fileID} /* ${path.posix.basename(file.rel)} */,`);
}
groupDefs.push(
  [
    `\t\t${uiTestsGroupID} /* ${UI_TESTS_NAME} */ = {isa = PBXGroup;`,
    `\t\t\tchildren = (\n${uiTestGroupChildren.join("\n")}\n\t\t\t);`,
    `\t\t\tpath = ${UI_TESTS_NAME};`,
    `\t\t\tsourceTree = "<group>";`,
    "\t\t};",
  ].join("\n")
);

// MARK: structural identifiers

const projectID = uuid("project");
const mainGroupID = uuid("group:main");
const productsGroupID = uuid("group:products");
const webFolderID = uuid("ref:web-folder");
const targetID = uuid("target");
const productID = uuid("product");
const sourcesPhaseID = uuid("phase:sources");
const frameworksPhaseID = uuid("phase:frameworks");
const resourcesPhaseID = uuid("phase:resources");
const webPhaseID = uuid("phase:web");
const projectConfigListID = uuid("configlist:project");
const targetConfigListID = uuid("configlist:target");
const projectDebugID = uuid("config:project:debug");
const projectReleaseID = uuid("config:project:release");
const targetDebugID = uuid("config:target:debug");
const targetReleaseID = uuid("config:target:release");

const testsTargetID = uuid("tests:target");
const testsProductID = uuid("tests:product");
const testsSourcesPhaseID = uuid("tests:phase:sources");
const testsFrameworksPhaseID = uuid("tests:phase:frameworks");
const testsResourcesPhaseID = uuid("tests:phase:resources");
const testsConfigListID = uuid("tests:configlist");
const testsDebugID = uuid("tests:config:debug");
const testsReleaseID = uuid("tests:config:release");
const testDependencyID = uuid("tests:dependency");
const testProxyID = uuid("tests:proxy");

const uiTestsTargetID = uuid("uitests:target");
const uiTestsProductID = uuid("uitests:product");
const uiTestsSourcesPhaseID = uuid("uitests:phase:sources");
const uiTestsFrameworksPhaseID = uuid("uitests:phase:frameworks");
const uiTestsConfigListID = uuid("uitests:configlist");
const uiTestsDebugID = uuid("uitests:config:debug");
const uiTestsReleaseID = uuid("uitests:config:release");
const uiTestDependencyID = uuid("uitests:dependency");
const uiTestProxyID = uuid("uitests:proxy");

const sourceBuildFiles = swiftFiles.map((file) => {
  const fileID = uuid(`file:${file.rel}`);
  const buildID = uuid(`build:${file.rel}`);
  return `\t\t${buildID} /* ${file.rel} in Sources */ = {isa = PBXBuildFile; fileRef = ${fileID} /* ${path.posix.basename(
    file.rel
  )} */; };`;
});
const testBuildFiles = testFiles.map((file) => {
  const fileID = uuid(`test-file:${file.rel}`);
  const buildID = uuid(`test-build:${file.rel}`);
  return `\t\t${buildID} /* ${file.rel} in Sources */ = {isa = PBXBuildFile; fileRef = ${fileID} /* ${path.posix.basename(
    file.rel
  )} */; };`;
});
const uiTestBuildFiles = uiTestFiles.map((file) => {
  const fileID = uuid(`uitest-file:${file.rel}`);
  const buildID = uuid(`uitest-build:${file.rel}`);
  return `\t\t${buildID} /* ${file.rel} in Sources */ = {isa = PBXBuildFile; fileRef = ${fileID} /* ${path.posix.basename(
    file.rel
  )} */; };`;
});
const resourceBuildFiles = assetCatalogs.map((file) => {
  const fileID = uuid(`file:${file.rel}`);
  const buildID = uuid(`build:${file.rel}`);
  return `\t\t${buildID} /* ${file.rel} in Resources */ = {isa = PBXBuildFile; fileRef = ${fileID} /* ${path.posix.basename(
    file.rel
  )} */; };`;
});

const resourceRefs = assetCatalogs.map((file) => {
  const buildID = uuid(`build:${file.rel}`);
  return `\t\t\t\t${buildID} /* ${path.posix.basename(file.rel)} in Resources */,`;
});
const sourceRefs = swiftFiles.map((file) => {
  const buildID = uuid(`build:${file.rel}`);
  return `\t\t\t\t${buildID} /* ${path.posix.basename(file.rel)} in Sources */,`;
});
const testSourceRefs = testFiles.map((file) => {
  const buildID = uuid(`test-build:${file.rel}`);
  return `\t\t\t\t${buildID} /* ${path.posix.basename(file.rel)} in Sources */,`;
});
const uiTestSourceRefs = uiTestFiles.map((file) => {
  const buildID = uuid(`uitest-build:${file.rel}`);
  return `\t\t\t\t${buildID} /* ${path.posix.basename(file.rel)} in Sources */,`;
});

const webScript = [
  "set -euo pipefail",
  "",
  'WEB_SOURCE="${SRCROOT}/Resources/Web"',
  'WEB_DEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/Web"',
  "",
  'rm -rf "${WEB_DEST}"',
  'mkdir -p "${WEB_DEST}"',
  'ditto "${WEB_SOURCE}" "${WEB_DEST}"',
  "",
].join("\n");

const projectDebugSettings = [
  ["ALWAYS_SEARCH_USER_PATHS", "NO"],
  ["ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS", "YES"],
  ["CLANG_ANALYZER_NONNULL", "YES"],
  ["CLANG_ANALYZER_NUMBER_OBJECT_CONVERSION", "YES_AGGRESSIVE"],
  ["CLANG_CXX_LANGUAGE_STANDARD", "gnu++20"],
  ["CLANG_ENABLE_MODULES", "YES"],
  ["CLANG_ENABLE_OBJC_ARC", "YES"],
  ["CLANG_ENABLE_OBJC_WEAK", "YES"],
  ["CLANG_WARN_BLOCK_CAPTURE_AUTORELEASING", "YES"],
  ["CLANG_WARN_BOOL_CONVERSION", "YES"],
  ["CLANG_WARN_COMMA", "YES"],
  ["CLANG_WARN_CONSTANT_CONVERSION", "YES"],
  ["CLANG_WARN_DEPRECATED_OBJC_IMPLEMENTATIONS", "YES"],
  ["CLANG_WARN_DIRECT_OBJC_ISA_USAGE", "YES_ERROR"],
  ["CLANG_WARN_DOCUMENTATION_COMMENTS", "YES"],
  ["CLANG_WARN_EMPTY_BODY", "YES"],
  ["CLANG_WARN_ENUM_CONVERSION", "YES"],
  ["CLANG_WARN_INFINITE_RECURSION", "YES"],
  ["CLANG_WARN_INT_CONVERSION", "YES"],
  ["CLANG_WARN_NON_LITERAL_NULL_CONVERSION", "YES"],
  ["CLANG_WARN_OBJC_IMPLICIT_RETAIN_SELF", "YES"],
  ["CLANG_WARN_OBJC_LITERAL_CONVERSION", "YES"],
  ["CLANG_WARN_OBJC_ROOT_CLASS", "YES_ERROR"],
  ["CLANG_WARN_QUOTED_INCLUDE_IN_FRAMEWORK_HEADER", "YES"],
  ["CLANG_WARN_RANGE_LOOP_ANALYSIS", "YES"],
  ["CLANG_WARN_STRICT_PROTOTYPES", "YES"],
  ["CLANG_WARN_SUSPICIOUS_MOVE", "YES"],
  ["CLANG_WARN_UNGUARDED_AVAILABILITY", "YES_AGGRESSIVE"],
  ["CLANG_WARN_UNREACHABLE_CODE", "YES"],
  ["CLANG_WARN__DUPLICATE_METHOD_MATCH", "YES"],
  ["COPY_PHASE_STRIP", "NO"],
  ["DEBUG_INFORMATION_FORMAT", "dwarf"],
  ["ENABLE_STRICT_OBJC_MSGSEND", "YES"],
  ["ENABLE_TESTABILITY", "YES"],
  ["ENABLE_USER_SCRIPT_SANDBOXING", "NO"],
  ["GCC_C_LANGUAGE_STANDARD", "gnu17"],
  ["GCC_DYNAMIC_NO_PIC", "NO"],
  ["GCC_NO_COMMON_BLOCKS", "YES"],
  ["GCC_OPTIMIZATION_LEVEL", "0"],
  ["GCC_PREPROCESSOR_DEFINITIONS", ["DEBUG=1", "$(inherited)"]],
  ["GCC_WARN_64_TO_32_BIT_CONVERSION", "YES"],
  ["GCC_WARN_ABOUT_RETURN_TYPE", "YES_ERROR"],
  ["GCC_WARN_UNDECLARED_SELECTOR", "YES"],
  ["GCC_WARN_UNINITIALIZED_AUTOS", "YES_AGGRESSIVE"],
  ["GCC_WARN_UNUSED_FUNCTION", "YES"],
  ["GCC_WARN_UNUSED_VARIABLE", "YES"],
  ["IPHONEOS_DEPLOYMENT_TARGET", "26.0"],
  ["LOCALIZATION_PREFERS_STRING_CATALOGS", "YES"],
  ["MTL_ENABLE_DEBUG_INFO", "INCLUDE_SOURCE"],
  ["MTL_FAST_MATH", "YES"],
  ["ONLY_ACTIVE_ARCH", "YES"],
  ["SDKROOT", "iphoneos"],
  ["SWIFT_ACTIVE_COMPILATION_CONDITIONS", "DEBUG $(inherited)"],
  ["SWIFT_OPTIMIZATION_LEVEL", "-Onone"],
  ["SWIFT_VERSION", "6.0"],
];

const projectReleaseSettings = projectDebugSettings
  .filter(([key]) =>
    ![
      "GCC_DYNAMIC_NO_PIC",
      "GCC_OPTIMIZATION_LEVEL",
      "GCC_PREPROCESSOR_DEFINITIONS",
      "MTL_ENABLE_DEBUG_INFO",
      "ONLY_ACTIVE_ARCH",
      "SWIFT_ACTIVE_COMPILATION_CONDITIONS",
      "SWIFT_OPTIMIZATION_LEVEL",
      "ENABLE_TESTABILITY",
      "DEBUG_INFORMATION_FORMAT",
    ].includes(key)
  )
  .concat([
    ["DEBUG_INFORMATION_FORMAT", "dwarf-with-dsym"],
    ["ENABLE_NS_ASSERTIONS", "NO"],
    ["MTL_ENABLE_DEBUG_INFO", "NO"],
    ["SWIFT_COMPILATION_MODE", "wholemodule"],
    ["SWIFT_OPTIMIZATION_LEVEL", "-O"],
    ["VALIDATE_PRODUCT", "YES"],
  ]);

const targetSettings = [
  ["ASSETCATALOG_COMPILER_APPICON_NAME", "AppIcon"],
  ["ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME", "AccentColor"],
  ["CODE_SIGN_STYLE", "Automatic"],
  ["CURRENT_PROJECT_VERSION", CURRENT_PROJECT_VERSION],
  ["ENABLE_PREVIEWS", "YES"],
  ["GENERATE_INFOPLIST_FILE", "NO"],
  ["INFOPLIST_FILE", `${APP_NAME}/Info.plist`],
  ["LD_RUNPATH_SEARCH_PATHS", ["$(inherited)", "@executable_path/Frameworks"]],
  ["MARKETING_VERSION", MARKETING_VERSION],
  ["PRODUCT_BUNDLE_IDENTIFIER", BUNDLE_ID],
  ["PRODUCT_NAME", "$(TARGET_NAME)"],
  ["SUPPORTED_PLATFORMS", "iphoneos iphonesimulator"],
  ["SUPPORTS_MACCATALYST", "NO"],
  ["SWIFT_EMIT_LOC_STRINGS", "YES"],
  ["SWIFT_VERSION", "6.0"],
  ["TARGETED_DEVICE_FAMILY", "1,2"],
];

const testTargetSettings = [
  ["BUNDLE_LOADER", "$(TEST_HOST)"],
  ["CODE_SIGN_STYLE", "Automatic"],
  ["CURRENT_PROJECT_VERSION", CURRENT_PROJECT_VERSION],
  ["GENERATE_INFOPLIST_FILE", "YES"],
  ["LD_RUNPATH_SEARCH_PATHS", ["$(inherited)", "@executable_path/Frameworks", "@loader_path/Frameworks"]],
  ["MARKETING_VERSION", MARKETING_VERSION],
  ["PRODUCT_BUNDLE_IDENTIFIER", TESTS_BUNDLE_ID],
  ["PRODUCT_NAME", "$(TARGET_NAME)"],
  ["SUPPORTED_PLATFORMS", "iphoneos iphonesimulator"],
  ["SWIFT_VERSION", "6.0"],
  ["TARGETED_DEVICE_FAMILY", "1,2"],
  ["TEST_HOST", `$(BUILT_PRODUCTS_DIR)/${APP_NAME}.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/${APP_NAME}`],
];

const uiTestTargetSettings = [
  ["CODE_SIGN_STYLE", "Automatic"],
  ["CURRENT_PROJECT_VERSION", CURRENT_PROJECT_VERSION],
  ["GENERATE_INFOPLIST_FILE", "YES"],
  ["LD_RUNPATH_SEARCH_PATHS", ["$(inherited)", "@executable_path/Frameworks", "@loader_path/Frameworks"]],
  ["MARKETING_VERSION", MARKETING_VERSION],
  ["PRODUCT_BUNDLE_IDENTIFIER", UI_TESTS_BUNDLE_ID],
  ["PRODUCT_NAME", "$(TARGET_NAME)"],
  ["SUPPORTED_PLATFORMS", "iphoneos iphonesimulator"],
  ["SWIFT_VERSION", "6.0"],
  ["TARGETED_DEVICE_FAMILY", "1,2"],
  ["TEST_TARGET_NAME", APP_NAME],
];

const section = (name, body) => `/* Begin ${name} section */\n${body}\n/* End ${name} section */`;

const pbx = `// !$*UTF8*$!
{
\tarchiveVersion = 1;
\tclasses = {
\t};
\tobjectVersion = 56;
\tobjects = {

${section("PBXBuildFile", [...sourceBuildFiles, ...testBuildFiles, ...uiTestBuildFiles, ...resourceBuildFiles].join("\n"))}

${section(
  "PBXContainerItemProxy",
  `\t\t${testProxyID} /* PBXContainerItemProxy */ = {\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = ${projectID} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = ${targetID};\n\t\t\tremoteInfo = ${APP_NAME};\n\t\t};\n\t\t${uiTestProxyID} /* PBXContainerItemProxy */ = {\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = ${projectID} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = ${targetID};\n\t\t\tremoteInfo = ${APP_NAME};\n\t\t};`
)}

${section(
  "PBXFileReference",
  [
    `\t\t${productID} /* ${APP_NAME}.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = ${APP_NAME}.app; sourceTree = BUILT_PRODUCTS_DIR; };`,
    `\t\t${testsProductID} /* ${TESTS_NAME}.xctest */ = {isa = PBXFileReference; explicitFileType = wrapper.cfbundle; includeInIndex = 0; path = ${TESTS_NAME}.xctest; sourceTree = BUILT_PRODUCTS_DIR; };`,
    `\t\t${uiTestsProductID} /* ${UI_TESTS_NAME}.xctest */ = {isa = PBXFileReference; explicitFileType = wrapper.cfbundle; includeInIndex = 0; path = ${UI_TESTS_NAME}.xctest; sourceTree = BUILT_PRODUCTS_DIR; };`,
    `\t\t${webFolderID} /* Web */ = {isa = PBXFileReference; lastKnownFileType = folder; path = Resources/Web; sourceTree = SOURCE_ROOT; };`,
    ...fileRefDefs,
    ...testFileRefs,
    ...uiTestFileRefs,
  ].join("\n")
)}

${section(
  "PBXFrameworksBuildPhase",
  `\t\t${frameworksPhaseID} /* Frameworks */ = {\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n\t\t${testsFrameworksPhaseID} /* Frameworks */ = {\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n\t\t${uiTestsFrameworksPhaseID} /* Frameworks */ = {\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};`
)}

${section(
  "PBXGroup",
  [
    `\t\t${mainGroupID} = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t${rootGroupID} /* ${APP_NAME} */,\n\t\t\t\t${testsGroupID} /* ${TESTS_NAME} */,\n\t\t\t\t${uiTestsGroupID} /* ${UI_TESTS_NAME} */,\n\t\t\t\t${webFolderID} /* Web */,\n\t\t\t\t${productsGroupID} /* Products */,\n\t\t\t);\n\t\t\tsourceTree = "<group>";\n\t\t};`,
    `\t\t${productsGroupID} /* Products */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t${productID} /* ${APP_NAME}.app */,\n\t\t\t\t${testsProductID} /* ${TESTS_NAME}.xctest */,\n\t\t\t\t${uiTestsProductID} /* ${UI_TESTS_NAME}.xctest */,\n\t\t\t);\n\t\t\tname = Products;\n\t\t\tsourceTree = "<group>";\n\t\t};`,
    ...groupDefs,
  ].join("\n")
)}

${section(
  "PBXNativeTarget",
  `\t\t${targetID} /* ${APP_NAME} */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${targetConfigListID} /* Build configuration list for PBXNativeTarget "${APP_NAME}" */;\n\t\t\tbuildPhases = (\n\t\t\t\t${sourcesPhaseID} /* Sources */,\n\t\t\t\t${frameworksPhaseID} /* Frameworks */,\n\t\t\t\t${resourcesPhaseID} /* Resources */,\n\t\t\t\t${webPhaseID} /* Copy Web Resources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = ${APP_NAME};\n\t\t\tproductName = ${APP_NAME};\n\t\t\tproductReference = ${productID} /* ${APP_NAME}.app */;\n\t\t\tproductType = "com.apple.product-type.application";\n\t\t};\n\t\t${testsTargetID} /* ${TESTS_NAME} */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${testsConfigListID} /* Build configuration list for PBXNativeTarget "${TESTS_NAME}" */;\n\t\t\tbuildPhases = (\n\t\t\t\t${testsSourcesPhaseID} /* Sources */,\n\t\t\t\t${testsFrameworksPhaseID} /* Frameworks */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t\t${testDependencyID} /* PBXTargetDependency */,\n\t\t\t);\n\t\t\tname = ${TESTS_NAME};\n\t\t\tproductName = ${TESTS_NAME};\n\t\t\tproductReference = ${testsProductID} /* ${TESTS_NAME}.xctest */;\n\t\t\tproductType = "com.apple.product-type.bundle.unit-test";\n\t\t};\n\t\t${uiTestsTargetID} /* ${UI_TESTS_NAME} */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${uiTestsConfigListID} /* Build configuration list for PBXNativeTarget "${UI_TESTS_NAME}" */;\n\t\t\tbuildPhases = (\n\t\t\t\t${uiTestsSourcesPhaseID} /* Sources */,\n\t\t\t\t${uiTestsFrameworksPhaseID} /* Frameworks */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t\t${uiTestDependencyID} /* PBXTargetDependency */,\n\t\t\t);\n\t\t\tname = ${UI_TESTS_NAME};\n\t\t\tproductName = ${UI_TESTS_NAME};\n\t\t\tproductReference = ${uiTestsProductID} /* ${UI_TESTS_NAME}.xctest */;\n\t\t\tproductType = "com.apple.product-type.bundle.ui-testing";\n\t\t};`
)}

${section(
  "PBXProject",
  `\t\t${projectID} /* Project object */ = {\n\t\t\tisa = PBXProject;\n\t\t\tattributes = {\n\t\t\t\tBuildIndependentTargetsInParallel = 1;\n\t\t\t\tLastSwiftUpdateCheck = 2600;\n\t\t\t\tLastUpgradeCheck = 2600;\n\t\t\t\tTargetAttributes = {\n\t\t\t\t\t${targetID} = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 26.0;\n\t\t\t\t\t};\n\t\t\t\t\t${testsTargetID} = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 26.0;\n\t\t\t\t\t\tTestTargetID = ${targetID};\n\t\t\t\t\t};\n\t\t\t\t\t${uiTestsTargetID} = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 26.0;\n\t\t\t\t\t\tTestTargetID = ${targetID};\n\t\t\t\t\t};\n\t\t\t\t};\n\t\t\t};\n\t\t\tbuildConfigurationList = ${projectConfigListID} /* Build configuration list for PBXProject "${APP_NAME}" */;\n\t\t\tcompatibilityVersion = "Xcode 14.0";\n\t\t\tdevelopmentRegion = en;\n\t\t\thasScannedForEncodings = 0;\n\t\t\tknownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t\tru,\n\t\t\t);\n\t\t\tmainGroup = ${mainGroupID};\n\t\t\tproductRefGroup = ${productsGroupID} /* Products */;\n\t\t\tprojectDirPath = "";\n\t\t\tprojectRoot = "";\n\t\t\ttargets = (\n\t\t\t\t${targetID} /* ${APP_NAME} */,\n\t\t\t\t${testsTargetID} /* ${TESTS_NAME} */,\n\t\t\t\t${uiTestsTargetID} /* ${UI_TESTS_NAME} */,\n\t\t\t);\n\t\t};`
)}

${section(
  "PBXResourcesBuildPhase",
  `\t\t${resourcesPhaseID} /* Resources */ = {\n\t\t\tisa = PBXResourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${resourceRefs.join(
    "\n"
  )}\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};`
)}

${section(
  "PBXShellScriptBuildPhase",
  `\t\t${webPhaseID} /* Copy Web Resources */ = {\n\t\t\tisa = PBXShellScriptBuildPhase;\n\t\t\talwaysOutOfDate = 0;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\tinputFileListPaths = (\n\t\t\t);\n\t\t\tinputPaths = (\n\t\t\t\t"$(SRCROOT)/Resources/Web",\n\t\t\t);\n\t\t\tname = "Copy Web Resources";\n\t\t\toutputFileListPaths = (\n\t\t\t);\n\t\t\toutputPaths = (\n\t\t\t\t"$(TARGET_BUILD_DIR)/$(UNLOCALIZED_RESOURCES_FOLDER_PATH)/Web",\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t\tshellPath = /bin/sh;\n\t\t\tshellScript = ${serialize(webScript)};\n\t\t};`
)}

${section(
  "PBXSourcesBuildPhase",
  `\t\t${sourcesPhaseID} /* Sources */ = {\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${sourceRefs.join(
    "\n"
  )}\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n\t\t${testsSourcesPhaseID} /* Sources */ = {\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${testSourceRefs.join(
    "\n"
  )}\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n\t\t${uiTestsSourcesPhaseID} /* Sources */ = {\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${uiTestSourceRefs.join(
    "\n"
  )}\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};`
)}

${section(
  "PBXTargetDependency",
  `\t\t${testDependencyID} /* PBXTargetDependency */ = {\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = ${targetID} /* ${APP_NAME} */;\n\t\t\ttargetProxy = ${testProxyID} /* PBXContainerItemProxy */;\n\t\t};\n\t\t${uiTestDependencyID} /* PBXTargetDependency */ = {\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = ${targetID} /* ${APP_NAME} */;\n\t\t\ttargetProxy = ${uiTestProxyID} /* PBXContainerItemProxy */;\n\t\t};`
)}

${section(
  "XCBuildConfiguration",
  [
    `\t\t${projectDebugID} /* Debug */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      projectDebugSettings
    )}\n\t\t\t};\n\t\t\tname = Debug;\n\t\t};`,
    `\t\t${projectReleaseID} /* Release */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      projectReleaseSettings
    )}\n\t\t\t};\n\t\t\tname = Release;\n\t\t};`,
    `\t\t${targetDebugID} /* Debug */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      targetSettings
    )}\n\t\t\t};\n\t\t\tname = Debug;\n\t\t};`,
    `\t\t${targetReleaseID} /* Release */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      targetSettings
    )}\n\t\t\t};\n\t\t\tname = Release;\n\t\t};`,
    `\t\t${testsDebugID} /* Debug */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      testTargetSettings
    )}\n\t\t\t};\n\t\t\tname = Debug;\n\t\t};`,
    `\t\t${testsReleaseID} /* Release */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      testTargetSettings
    )}\n\t\t\t};\n\t\t\tname = Release;\n\t\t};`,
    `\t\t${uiTestsDebugID} /* Debug */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      uiTestTargetSettings
    )}\n\t\t\t};\n\t\t\tname = Debug;\n\t\t};`,
    `\t\t${uiTestsReleaseID} /* Release */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${settings(
      uiTestTargetSettings
    )}\n\t\t\t};\n\t\t\tname = Release;\n\t\t};`,
  ].join("\n")
)}

${section(
  "XCConfigurationList",
  [
    `\t\t${projectConfigListID} /* Build configuration list for PBXProject "${APP_NAME}" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${projectDebugID} /* Debug */,\n\t\t\t\t${projectReleaseID} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};`,
    `\t\t${targetConfigListID} /* Build configuration list for PBXNativeTarget "${APP_NAME}" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${targetDebugID} /* Debug */,\n\t\t\t\t${targetReleaseID} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};`,
    `\t\t${testsConfigListID} /* Build configuration list for PBXNativeTarget "${TESTS_NAME}" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${testsDebugID} /* Debug */,\n\t\t\t\t${testsReleaseID} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};`,
    `\t\t${uiTestsConfigListID} /* Build configuration list for PBXNativeTarget "${UI_TESTS_NAME}" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${uiTestsDebugID} /* Debug */,\n\t\t\t\t${uiTestsReleaseID} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};`,
  ].join("\n")
)}
\t};
\trootObject = ${projectID} /* Project object */;
}
`;

const scheme = `<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "2600"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${targetID}"
               BuildableName = "${APP_NAME}.app"
               BlueprintName = "${APP_NAME}"
               ReferencedContainer = "container:${APP_NAME}.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "NO"
            buildForProfiling = "NO"
            buildForArchiving = "NO"
            buildForAnalyzing = "YES">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${testsTargetID}"
               BuildableName = "${TESTS_NAME}.xctest"
               BlueprintName = "${TESTS_NAME}"
               ReferencedContainer = "container:${APP_NAME}.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "NO"
            buildForProfiling = "NO"
            buildForArchiving = "NO"
            buildForAnalyzing = "YES">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${uiTestsTargetID}"
               BuildableName = "${UI_TESTS_NAME}.xctest"
               BlueprintName = "${UI_TESTS_NAME}"
               ReferencedContainer = "container:${APP_NAME}.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      shouldUseLaunchSchemeArgsEnv = "YES">
      <Testables>
         <TestableReference
            skipped = "NO">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${testsTargetID}"
               BuildableName = "${TESTS_NAME}.xctest"
               BlueprintName = "${TESTS_NAME}"
               ReferencedContainer = "container:${APP_NAME}.xcodeproj">
            </BuildableReference>
         </TestableReference>
         <TestableReference
            skipped = "NO">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${uiTestsTargetID}"
               BuildableName = "${UI_TESTS_NAME}.xctest"
               BlueprintName = "${UI_TESTS_NAME}"
               ReferencedContainer = "container:${APP_NAME}.xcodeproj">
            </BuildableReference>
         </TestableReference>
      </Testables>
      <MacroExpansion>
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "${targetID}"
            BuildableName = "${APP_NAME}.app"
            BlueprintName = "${APP_NAME}"
            ReferencedContainer = "container:${APP_NAME}.xcodeproj">
         </BuildableReference>
      </MacroExpansion>
   </TestAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "${targetID}"
            BuildableName = "${APP_NAME}.app"
            BlueprintName = "${APP_NAME}"
            ReferencedContainer = "container:${APP_NAME}.xcodeproj">
         </BuildableReference>
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction
      buildConfiguration = "Release"
      shouldUseLaunchSchemeArgsEnv = "YES"
      savedToolIdentifier = ""
      useCustomWorkingDirectory = "NO"
      debugDocumentVersioning = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "${targetID}"
            BuildableName = "${APP_NAME}.app"
            BlueprintName = "${APP_NAME}"
            ReferencedContainer = "container:${APP_NAME}.xcodeproj">
         </BuildableReference>
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction
      buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
`;

await mkdir(path.join(projectDir, "xcshareddata", "xcschemes"), { recursive: true });
await writeFile(path.join(projectDir, "project.pbxproj"), pbx, "utf8");
await writeFile(path.join(projectDir, "xcshareddata", "xcschemes", `${APP_NAME}.xcscheme`), scheme, "utf8");

console.log(`Generated ${path.join(projectDir, "project.pbxproj")}`);
console.log(
  `  ${swiftFiles.length} Swift files, ${testFiles.length} unit tests, ${uiTestFiles.length} UI tests, ${assetCatalogs.length} asset catalogs`
);
console.log(`  version ${MARKETING_VERSION} (${CURRENT_PROJECT_VERSION})`);
console.log(`  web folder ${webFolder}`);

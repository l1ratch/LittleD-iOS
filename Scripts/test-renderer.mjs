// Renderer edge-case tests in jsdom.
//
// Run with: npm test  (or node Scripts/test-renderer.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const templatePath = path.join(root, "Resources", "Web", "template.html");

async function createRenderer() {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => {
    if (!/Not implemented/i.test(String(error))) {
      console.error("jsdom error:", error.message);
    }
  });

  const dom = await JSDOM.fromFile(templatePath, {
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
    virtualConsole,
    url: pathToFileURL(templatePath).href
  });

  const { window } = dom;
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {}
  });
  window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  window.Element.prototype.scrollIntoView = function () {};
  window.scrollTo = () => {};

  await new Promise((resolve) => {
    if (window.document.readyState === "complete") resolve();
    else window.addEventListener("load", resolve);
  });

  assert.ok(window.LittleD, "window.LittleD must be exposed");
  return { dom, window, LittleD: window.LittleD };
}

async function render(window, LittleD, text, format = "markdown") {
  return JSON.parse(
    await LittleD.renderJSON({
      text,
      format,
      theme: "notion",
      scheme: "light",
      fontScale: 1
    })
  );
}

test("Cyrillic, quotes and emoji headings get stable unique ids", async () => {
  const { window, LittleD } = await createRenderer();
  const source = [
    "# Выводы",
    "",
    "## «Итоги» и эмодзи 📚",
    "",
    "## Выводы",
    "",
    "### `a < b && c > d`",
    "",
    "#### 100% готово",
    "",
    "##### Пятый уровень не в TOC"
  ].join("\n");

  const result = await render(window, LittleD, source);
  const ids = result.headings.map((heading) => heading.id);
  const levels = result.headings.map((heading) => heading.level);

  assert.deepEqual(levels, [1, 2, 2, 3, 4]);
  assert.equal(new Set(ids).size, ids.length, "heading ids must be unique");
  assert.equal(ids[0], "выводы");
  assert.ok(ids.includes("выводы-2"), "the duplicate heading gets a suffix");
  assert.ok(ids[1].startsWith("итоги"), "quotes and emoji do not break the id");
  assert.equal(ids[2], "выводы-2");
  assert.ok(!/[<>«»📚]/.test(ids.join("")), "unsafe characters stay out of ids");

  assert.equal(LittleD.scrollToHeading(ids[0]), true);
  assert.equal(LittleD.scrollToHeading(ids[1]), true);
  assert.equal(LittleD.scrollToHeading("такого-заголовка-нет"), false);
  window.close();
});

test("Empty and whitespace-only documents render the empty state", async () => {
  const { window, LittleD } = await createRenderer();
  const result = await render(window, LittleD, "   \n\t\n");

  assert.deepEqual(result.headings, []);
  const content = window.document.getElementById("content");
  assert.match(content.textContent, /Документ пуст/);

  window.close();
});

test("Heading text is treated as data, never as markup or script", async () => {
  const { window, LittleD } = await createRenderer();
  const source = [
    '# ); window.__littledXss = 1; //',
    "",
    '<script>window.__littledXss = 2</script>',
    "",
    '<img src="x" onerror="window.__littledXss = 3">',
    "",
    "## <b>bold</b> in a heading"
  ].join("\n");

  const result = await render(window, LittleD, source);

  assert.equal(window.__littledXss, undefined, "no document script may execute");
  assert.equal(window.document.querySelectorAll("#content script").length, 0);
  assert.equal(window.document.querySelectorAll("#content img[onerror]").length, 0);
  assert.equal(result.headings.length, 2, "raw HTML headings are still counted safely");
  assert.ok(result.headings[1].text.includes("bold"));

  window.close();
});

test("applySettings applies theme, scheme and font scale atomically", async () => {
  const { window, LittleD } = await createRenderer();

  assert.equal(
    LittleD.applySettings({ theme: "github", scheme: "dark", fontScale: 1.4 }),
    true
  );
  assert.ok(window.document.body.classList.contains("theme-github"));
  assert.equal(window.document.documentElement.dataset.scheme, "dark");
  assert.equal(
    window.document.documentElement.style.getPropertyValue("--reader-font-scale"),
    "1.4"
  );

  LittleD.applySettings({ fontScale: 42 });
  assert.equal(LittleD.getFontScale(), 2, "font scale is clamped");
  window.close();
});

test("HTML iframe heading collection assigns unique ids", async () => {
  const { window, LittleD } = await createRenderer();
  const frame = window.document.createElement("iframe");
  window.document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(
    "<!DOCTYPE html><html><body>" +
      "<h1>Выводы</h1><h2>Выводы</h2><h3>Выводы</h3>" +
      "<h2>Итог</h2><h5>Слишком глубоко</h5>" +
      "</body></html>"
  );
  doc.close();

  const headings = LittleD.__test.collectFrameHeadings(frame);
  const ids = Array.from(headings, (heading) => heading.id);
  assert.equal(ids.join("|"), "выводы|выводы-2|выводы-3|итог");
  window.close();
});

test("A large document renders all h1-h4 headings without losing uniqueness", async () => {
  const { window, LittleD } = await createRenderer();
  const sections = [];
  for (let index = 0; index < 600; index += 1) {
    sections.push(`## Раздел ${index}`);
    sections.push(`Текст раздела ${index}. `.repeat(80));
    sections.push(`### Выводы`);
  }

  const result = await render(window, LittleD, sections.join("\n\n"));
  const ids = result.headings.map((heading) => heading.id);

  assert.equal(result.headings.length, 1200);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(LittleD.getActiveHeadingId().length > 0, true);
  window.close();
});

test("Quarto front matter renders as a text-only header", async () => {
  const { window, LittleD } = await createRenderer();
  const result = JSON.parse(
    await LittleD.renderJSON({
      text: "# Раздел\n\nТекст",
      format: "markdown",
      theme: "notion",
      scheme: "light",
      fontScale: 1,
      meta: {
        title: 'Анализ <img src=x onerror="window.__metaXss = 1">',
        properties: [
          { label: "Автор", value: "Команда <b>LittleD</b>" },
          { label: "", value: "без метки" },
          { label: "Дата", value: "2026-02-14" }
        ]
      }
    })
  );

  const meta = window.document.querySelector(".doc-meta");
  assert.ok(meta, "metadata header must exist");
  assert.ok(meta.querySelector(".doc-meta-title").textContent.includes("<img"));
  assert.equal(window.document.querySelectorAll(".doc-meta img").length, 0);
  assert.equal(window.document.querySelectorAll(".doc-meta b").length, 0);
  assert.equal(window.__metaXss, undefined);
  assert.equal(
    Array.from(meta.querySelectorAll("dt"), (node) => node.textContent).join("|"),
    "Автор|Дата"
  );
  assert.equal(result.headings.length, 1);
  window.close();
});

test("Empty HTML document produces an empty table of contents", async () => {
  const { window, LittleD } = await createRenderer();
  const frame = window.document.createElement("iframe");
  window.document.body.appendChild(frame);
  frame.contentDocument.open();
  frame.contentDocument.write("<!DOCTYPE html><html><body><p>Без заголовков</p></body></html>");
  frame.contentDocument.close();

  assert.equal(LittleD.__test.collectFrameHeadings(frame).length, 0);
  window.close();
});

/* LittleD document renderer.
 *
 * The native layer never interpolates document text into JavaScript source.
 * It calls `window.LittleD.render(payload)` through `callAsyncJavaScript`,
 * passing a JSON object: { text, format, theme, scheme }. Everything below
 * treats that text as data, never as code.
 */
(function () {
  "use strict";

  var SCHEME_QUERY = "(prefers-color-scheme: dark)";
  var REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
  var CODE_OPEN = "\uE000";
  var CODE_CLOSE = "\uE001";

  var CALLOUT_META = {
    NOTE: { type: "note", label: "Примечание" },
    TIP: { type: "tip", label: "Совет" },
    IMPORTANT: { type: "important", label: "Важно" },
    WARNING: { type: "warning", label: "Внимание" },
    CAUTION: { type: "caution", label: "Осторожно" }
  };
  var LANGUAGE_LABELS = {
    text: "Текст",
    plaintext: "Текст",
    plain: "Текст",
    console: "Консоль"
  };

  var state = {
    content: null,
    markdown: null,
    theme: "notion",
    scheme: "light",
    fontScale: 1,
    headings: [],
    activeHeadingId: "",
    renderGeneration: 0,
    schemeQuery: null,
    schemeListener: null,
    frameObserver: null,
    listening: false
  };

  // MARK: Utilities

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function contentElement() {
    if (!state.content) state.content = document.getElementById("content");
    return state.content;
  }

  function setLoading(isLoading) {
    document.body.classList.toggle("is-loading", Boolean(isLoading));
  }

  function mediaMatches(query) {
    return Boolean(window.matchMedia && window.matchMedia(query).matches);
  }

  function prefersReducedMotion() {
    return mediaMatches(REDUCED_MOTION_QUERY);
  }

  // MARK: Theme and colour scheme

  function setTheme(theme) {
    var next = theme === "github" ? "github" : "notion";
    state.theme = next;
    if (!document.body) return;
    document.body.classList.remove("theme-notion", "theme-github");
    document.body.classList.add("theme-" + next);
  }

  function resolvedScheme() {
    return state.scheme === "system" ? (mediaMatches(SCHEME_QUERY) ? "dark" : "light") : state.scheme;
  }

  function applyScheme(scheme) {
    var next = scheme === "light" || scheme === "dark" ? scheme : "system";
    state.scheme = next;
    var resolved = resolvedScheme();
    document.documentElement.dataset.scheme = resolved;
    document.documentElement.style.colorScheme = resolved;
    applyFrameScheme();
  }

  // The reader font size is a multiplier on the theme's base size. It is
  // applied through a custom property so no reload is required.
  function applyFontScale(scale) {
    var next = Number(scale);
    if (!isFinite(next)) next = 1;
    next = Math.min(2, Math.max(0.6, next));
    state.fontScale = next;
    document.documentElement.style.setProperty("--reader-font-scale", String(next));
    return next;
  }

  function startSchemeWatcher() {
    if (!window.matchMedia) return;
    if (!state.schemeQuery) state.schemeQuery = window.matchMedia(SCHEME_QUERY);
    if (state.schemeListener) return;
    state.schemeListener = function () {
      if (state.scheme === "system") applyScheme("system");
    };
    if (state.schemeQuery.addEventListener) {
      state.schemeQuery.addEventListener("change", state.schemeListener);
    } else if (state.schemeQuery.addListener) {
      state.schemeQuery.addListener(state.schemeListener);
    }
  }

  // MARK: Markdown pipeline

  function getMarkdown() {
    if (state.markdown) return state.markdown;
    if (!window.markdownit) throw new Error("markdown-it is not loaded");
    var markdown = window.markdownit({
      html: true,
      linkify: true,
      typographer: true,
      breaks: false
    });
    markdown.renderer.rules.fence = renderFence;
    markdown.renderer.rules.code_block = renderIndentedCode;
    markdown.renderer.rules.heading_open = renderHeadingOpen;
    state.markdown = markdown;
    return markdown;
  }

  function highlight(code, language) {
    if (!window.hljs) return escapeHtml(code);
    try {
      if (language && window.hljs.getLanguage(language)) {
        return window.hljs.highlight(code, { language: language, ignoreIllegals: true }).value;
      }
      if (!language) {
        return window.hljs.highlightAuto(code).value;
      }
    } catch (error) {
      // Fall through to escaped plain text.
    }
    return escapeHtml(code);
  }

  function codeLabel(language) {
    if (!language) return LANGUAGE_LABELS.text;
    var lower = language.toLowerCase();
    return Object.prototype.hasOwnProperty.call(LANGUAGE_LABELS, lower)
      ? LANGUAGE_LABELS[lower]
      : language;
  }

  function codeShell(highlighted, language) {
    var classes = "hljs" + (language ? " language-" + escapeHtml(language) : "");
    return (
      '<div class="code-block">' +
      '<div class="code-head">' +
      '<span class="code-lang">' + escapeHtml(codeLabel(language)) + "</span>" +
      '<button type="button" class="copy-button" data-copy aria-label="Скопировать код">Копировать</button>' +
      "</div>" +
      "<pre><code class=\"" + classes + "\">" + highlighted + "</code></pre>" +
      "</div>"
    );
  }

  function renderFence(tokens, index) {
    var token = tokens[index];
    var info = (token.info || "").trim();
    var language = info.split(/\s+/)[0].replace(/^\./, "").toLowerCase();
    if (!/^[a-z0-9+#._-]+$/.test(language)) language = "";
    var plain = language === "text" || language === "plaintext" || language === "plain";
    var highlighted = plain ? escapeHtml(token.content) : highlight(token.content, language);
    return codeShell(highlighted, language);
  }

  function renderIndentedCode(tokens, index) {
    var code = tokens[index].content;
    return codeShell(highlight(code, ""), "");
  }

  function inlineText(token) {
    if (!token) return "";
    if (!token.children || token.children.length === 0) return token.content || "";
    return token.children
      .map(function (child) {
        if (child.type === "text" || child.type === "code_inline") return child.content;
        if (child.type === "image") return child.content || "";
        return "";
      })
      .join("");
  }

  function slugify(text) {
    var base = String(text)
      .toLowerCase()
      .trim()
      .replace(/[\s\u00A0]+/g, "-")
      .replace(/[^\p{L}\p{N}\-_]+/gu, "")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "");
    return base || "section";
  }

  function uniqueSlug(label, env) {
    var base = slugify(label);
    if (!env.slugCounts) env.slugCounts = {};
    var count = env.slugCounts[base] || 0;
    env.slugCounts[base] = count + 1;
    return count === 0 ? base : base + "-" + (count + 1);
  }

  function renderHeadingOpen(tokens, index, options, env, renderer) {
    var token = tokens[index];
    var level = Number(token.tag.slice(1)) || 1;
    var label = inlineText(tokens[index + 1]);
    var id = uniqueSlug(label, env);
    token.attrSet("id", id);
    if (!env.headings) env.headings = [];
    // The table of contents mirrors h1-h4, the same depth used for HTML documents.
    if (level <= 4) env.headings.push({ id: id, text: label, level: level });
    return renderer.renderToken(tokens, index, options);
  }

  // MARK: Code and math protection

  function stashToken(tokens, text) {
    var id = tokens.length;
    tokens.push(text);
    return CODE_OPEN + id + CODE_CLOSE;
  }

  function fenceAt(source, start) {
    var lineEnd = source.indexOf("\n", start);
    var firstLine = source.slice(start, lineEnd === -1 ? source.length : lineEnd);
    var match = /^(?: {0,3}>[ \t]?)* {0,3}(`{3,}|~{3,})(.*)$/.exec(firstLine);
    if (!match) return null;
    var character = match[1][0];
    var run = match[1].length;
    var cursor = lineEnd === -1 ? source.length : lineEnd + 1;
    while (cursor <= source.length) {
      var nextEnd = source.indexOf("\n", cursor);
      var line = source.slice(cursor, nextEnd === -1 ? source.length : nextEnd);
      var close = /^(?: {0,3}>[ \t]?)* {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === character && close[1].length >= run) {
        return { end: nextEnd === -1 ? source.length : nextEnd };
      }
      if (nextEnd === -1) break;
      cursor = nextEnd + 1;
    }
    return { end: source.length };
  }

  function protectCode(source) {
    var tokens = [];
    var output = [];
    var index = 0;
    var lineStart = true;
    var length = source.length;

    while (index < length) {
      if (lineStart) {
        var fence = fenceAt(source, index);
        if (fence) {
          output.push(stashToken(tokens, source.slice(index, fence.end)));
          index = fence.end;
          lineStart = false;
          continue;
        }
      }

      var character = source[index];
      if (character === "`") {
        var runEnd = index;
        while (runEnd < length && source[runEnd] === "`") runEnd += 1;
        var marker = source.slice(index, runEnd);
        var close = source.indexOf(marker, runEnd);
        if (close !== -1) {
          var end = close + marker.length;
          output.push(stashToken(tokens, source.slice(index, end)));
          index = end;
          lineStart = false;
          continue;
        }
      }

      output.push(character);
      lineStart = character === "\n";
      index += 1;
    }

    return { text: output.join(""), tokens: tokens };
  }

  function mathPlaceholder(tex, display) {
    var encoded = encodeURIComponent(tex);
    if (display) {
      return (
        '\n\n<div class="ld-math-display" data-display="true" data-tex="' + encoded + '"></div>\n\n'
      );
    }
    return '<span class="ld-math" data-display="false" data-tex="' + encoded + '"></span>';
  }

  function protectMath(text) {
    return text
      .replace(/\$\$([\s\S]+?)\$\$/g, function (match, tex) {
        return mathPlaceholder(tex, true);
      })
      .replace(/\\\[([\s\S]+?)\\\]/g, function (match, tex) {
        return mathPlaceholder(tex, true);
      })
      .replace(/\\\(([\s\S]+?)\\\)/g, function (match, tex) {
        return mathPlaceholder(tex, false);
      })
      .replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$/g, function (match, prefix, tex) {
        return prefix + mathPlaceholder(tex, false);
      });
  }

  function restoreCode(text, tokens) {
    return text.replace(/\uE000(\d+)\uE001/g, function (match, index) {
      return tokens[Number(index)] || "";
    });
  }

  function sanitize(html) {
    if (!window.DOMPurify) return html;
    try {
      return window.DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
        ADD_ATTR: ["target", "rel"],
        FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input"],
        FORBID_ATTR: ["srcset"]
      });
    } catch (error) {
      return html;
    }
  }

  function renderMarkdown(source) {
    var code = protectCode(source);
    var withMath = protectMath(code.text);
    var restored = restoreCode(withMath, code.tokens);
    var env = { headings: [], slugCounts: {} };
    var html = getMarkdown().render(restored, env);
    return { html: sanitize(html), headings: env.headings };
  }

  // MARK: DOM post-processing

  function calloutIcon(type) {
    var icons = {
      note: '<circle cx="8" cy="8" r="6.4"/><path d="M8 7.3v3.6"/><circle cx="8" cy="4.9" r=".6" fill="currentColor" stroke="none"/>',
      tip: '<path d="M8 2.2a4.3 4.3 0 0 0-2.5 7.8c.5.4.8 1 .8 1.6v.6h3.4v-.6c0-.6.3-1.2.8-1.6A4.3 4.3 0 0 0 8 2.2Z"/><path d="M6.6 14h2.8"/>',
      important: '<path d="M8 2.2 14 8l-6 5.8L2 8Z"/><path d="M8 6v2.6"/><circle cx="8" cy="10.6" r=".55" fill="currentColor" stroke="none"/>',
      warning: '<path d="M8 2.5 14 13H2Z"/><path d="M8 6.2v2.9"/><circle cx="8" cy="11.1" r=".55" fill="currentColor" stroke="none"/>',
      caution: '<path d="M5.4 2.3h5.2l3.1 3.1v5.2l-3.1 3.1H5.4l-3.1-3.1V5.4Z"/><path d="M8 4.9v3.3"/><circle cx="8" cy="10.6" r=".55" fill="currentColor" stroke="none"/>'
    };
    return (
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      (icons[type] || icons.note) +
      "</svg>"
    );
  }

  function transformCallouts(root) {
    var quotes = Array.prototype.slice.call(root.querySelectorAll("blockquote"));
    for (var index = quotes.length - 1; index >= 0; index -= 1) {
      var quote = quotes[index];
      if (!quote.isConnected || !quote.parentNode) continue;
      var children = Array.prototype.slice.call(quote.children);
      if (children.length === 0) continue;

      // Consecutive alert blockquotes merge into one blockquote when they are
      // separated by a blank line, so a single quote can hold several markers.
      var markers = [];
      for (var childIndex = 0; childIndex < children.length; childIndex += 1) {
        var info = parseCalloutParagraph(children[childIndex]);
        if (info) markers.push({ index: childIndex, info: info });
      }
      if (markers.length === 0) continue;

      var fragment = document.createDocumentFragment();
      for (var leading = 0; leading < markers[0].index; leading += 1) {
        fragment.appendChild(children[leading]);
      }

      for (var markerIndex = 0; markerIndex < markers.length; markerIndex += 1) {
        var marker = markers[markerIndex];
        var end = markerIndex + 1 < markers.length ? markers[markerIndex + 1].index : children.length;
        var meta = CALLOUT_META[marker.info.type];
        var title = marker.info.title;

        var callout = document.createElement("div");
        callout.className = "callout callout-" + meta.type;
        callout.setAttribute("role", "note");

        var head = document.createElement("div");
        head.className = "callout-head";
        head.innerHTML = calloutIcon(meta.type);
        var titleNode = document.createElement("span");
        titleNode.className = "callout-title";
        titleNode.textContent = title || meta.label;
        head.appendChild(titleNode);

        var body = document.createElement("div");
        body.className = "callout-body";
        if (marker.info.body) {
          var restParagraph = document.createElement("p");
          restParagraph.textContent = marker.info.body;
          body.appendChild(restParagraph);
        }
        for (var bodyIndex = marker.index + 1; bodyIndex < end; bodyIndex += 1) {
          body.appendChild(children[bodyIndex]);
        }

        callout.appendChild(head);
        callout.appendChild(body);
        fragment.appendChild(callout);
      }

      quote.parentNode.replaceChild(fragment, quote);
    }
  }

  function parseCalloutParagraph(paragraph) {
    if (!paragraph || paragraph.tagName !== "P") return null;
    var text = (paragraph.textContent || "").trim();
    var match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\n]*))?/.exec(text);
    if (!match) return null;
    var body = text.slice(match[0].length).replace(/^[ \t\r\n]+/, "");
    return {
      type: match[1],
      title: (match[2] || "").trim(),
      body: body
    };
  }

  function transformTaskLists(root) {
    var items = root.querySelectorAll("li");
    for (var index = 0; index < items.length; index += 1) {
      var item = items[index];
      var first = item.firstChild;
      if (!first || first.nodeType !== 3) continue;
      var match = /^\s*\[([ xX])\]\s+/.exec(first.nodeValue);
      if (!match) continue;

      var checked = match[1].toLowerCase() === "x";
      first.nodeValue = first.nodeValue.slice(match[0].length);

      var checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.disabled = true;
      checkbox.checked = checked;
      checkbox.setAttribute("aria-label", checked ? "Выполнено" : "Не выполнено");

      item.classList.add("task-list-item");
      item.insertBefore(checkbox, first);

      var list = item.parentElement;
      if (list && (list.tagName === "UL" || list.tagName === "OL")) {
        list.classList.add("contains-task-list");
      }
    }
  }

  function wrapTables(root) {
    var tables = root.querySelectorAll("table");
    for (var index = 0; index < tables.length; index += 1) {
      var table = tables[index];
      if (table.parentElement && table.parentElement.classList.contains("table-scroll")) continue;
      var wrapper = document.createElement("div");
      wrapper.className = "table-scroll";
      table.parentNode.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    }
  }

  function renderMath(root) {
    var nodes = root.querySelectorAll("[data-tex]");
    for (var index = 0; index < nodes.length; index += 1) {
      var node = nodes[index];
      var encoded = node.getAttribute("data-tex") || "";
      var tex = encoded;
      try {
        tex = decodeURIComponent(encoded);
      } catch (error) {
        tex = encoded;
      }
      var display = node.getAttribute("data-display") === "true";
      node.removeAttribute("data-tex");
      node.removeAttribute("data-display");

      if (window.katex && tex.length > 0) {
        try {
          window.katex.render(tex, node, {
            displayMode: display,
            throwOnError: false,
            strict: "ignore",
            trust: false
          });
          continue;
        } catch (error) {
          // Fall back to the raw TeX below.
        }
      }
      node.textContent = tex;
      node.classList.add("ld-math-fallback");
    }
  }

  function enhanceImages(root) {
    var images = root.querySelectorAll("img");
    for (var index = 0; index < images.length; index += 1) {
      var image = images[index];
      image.setAttribute("loading", "lazy");
      image.setAttribute("decoding", "async");
      if (!image.hasAttribute("alt")) image.setAttribute("alt", "");
    }
  }

  // MARK: Interaction

  function legacyCopy(text) {
    try {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      area.style.pointerEvents = "none";
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, text.length);
      var copied = document.execCommand("copy");
      document.body.removeChild(area);
      return copied;
    } catch (error) {
      return false;
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function scrollWindowTo(top) {
    try {
      window.scrollTo({ top: top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    } catch (error) {
      try {
        window.scrollTo(0, top);
      } catch (fallbackError) {
        // Embedded contexts without window scrolling.
      }
    }
  }

  // Matches the CSS inset under the Liquid Glass navigation bar.
  function readerScrollMargin() {
    try {
      var value = window.getComputedStyle(document.documentElement).getPropertyValue(
        "--reader-scroll-margin"
      );
      var parsed = parseFloat(value);
      return isFinite(parsed) ? parsed : 128;
    } catch (error) {
      return 128;
    }
  }

  function scrollToTarget(target) {
    try {
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start"
      });
    } catch (error) {
      target.scrollIntoView();
    }
  }

  function decodedFragment(href) {
    var id = href.charAt(0) === "#" ? href.slice(1) : href;
    try {
      return decodeURIComponent(id);
    } catch (error) {
      return id;
    }
  }

  function isExternalHref(href) {
    return /^(?:https?:|mailto:|tel:)/i.test(href);
  }

  // The native navigation policy cancels http(s) requests and opens them in the
  // system browser, so surfacing the URL here is enough. Anchor links never
  // reach the policy: they scroll inside the reader.
  function openInSystemBrowser(href) {
    try {
      window.location.href = href;
    } catch (error) {
      // Ignore URLs the platform refuses to route.
    }
  }

  function handleContentClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;

    var button = target.closest("[data-copy]");
    if (button) {
      var block = button.closest(".code-block");
      var code = block ? block.querySelector("pre code") : null;
      if (!code) return;
      event.preventDefault();
      var original = button.textContent;
      copyText(code.textContent || "").then(function (copied) {
        if (!copied) return;
        button.textContent = "Скопировано";
        button.classList.add("is-copied");
        window.setTimeout(function () {
          button.textContent = original;
          button.classList.remove("is-copied");
        }, 1600);
      });
      return;
    }

    var link = target.closest("a[href]");
    if (!link) return;
    var href = (link.getAttribute("href") || "").trim();
    if (!href) return;

    if (href.charAt(0) === "#") {
      event.preventDefault();
      var id = decodedFragment(href);
      if (!id) {
        scrollWindowTo(0);
        return;
      }
      var anchor = document.getElementById(id);
      if (anchor) scrollToTarget(anchor);
      return;
    }

    if (isExternalHref(href)) {
      event.preventDefault();
      openInSystemBrowser(href);
      return;
    }

    // Relative and arbitrary schemes would navigate away from the reader shell.
    event.preventDefault();
  }

  // MARK: HTML documents

  function stopFrameObserver() {
    if (!state.frameObserver) return;
    try {
      state.frameObserver.disconnect();
    } catch (error) {
      // Ignore a frame that is already gone.
    }
    state.frameObserver = null;
  }

  function resizeFrame(frame) {
    try {
      var doc = frame.contentDocument;
      if (!doc) return;
      var height = Math.max(
        doc.documentElement ? doc.documentElement.scrollHeight : 0,
        doc.body ? doc.body.scrollHeight : 0
      );
      if (height > 0) frame.style.height = Math.max(120, height) + "px";
    } catch (error) {
      // Cross-origin frame: keep the default height.
    }
  }

  function observeFrame(frame) {
    try {
      var doc = frame.contentDocument;
      if (!doc || !doc.body || !window.ResizeObserver) return;
      if (state.frameObserver) state.frameObserver.disconnect();
      var last = 0;
      state.frameObserver = new ResizeObserver(function () {
        var height = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
        if (Math.abs(height - last) > 1) {
          last = height;
          frame.style.height = Math.max(120, height) + "px";
        }
      });
      state.frameObserver.observe(doc.body);
    } catch (error) {
      // Cross-origin frame: no live resize.
    }
  }

  function applyFrameScheme() {
    var container = contentElement();
    var frame = container ? container.querySelector("iframe.html-frame") : null;
    if (!frame) return;
    try {
      var doc = frame.contentDocument;
      if (doc && doc.documentElement) {
        doc.documentElement.style.colorScheme = resolvedScheme();
      }
    } catch (error) {
      // Cross-origin frame: colours stay with the document.
    }
  }

  function scrollInsideFrame(frame, id) {
    if (!id) {
      scrollWindowTo(0);
      return;
    }
    try {
      var doc = frame.contentDocument;
      var target = doc && doc.getElementById(id);
      if (!target) return;
      var frameTop = frame.getBoundingClientRect().top + (window.pageYOffset || 0);
      scrollWindowTo(frameTop + target.getBoundingClientRect().top - readerScrollMargin());
    } catch (error) {
      // Cross-origin frame: nothing to scroll to.
    }
  }

  function handleFrameClick(event, frame) {
    var target = event.target;
    if (!target || !target.closest) return;
    var link = target.closest("a[href]");
    if (!link) return;
    var href = (link.getAttribute("href") || "").trim();
    if (!href) return;

    if (href.charAt(0) === "#") {
      event.preventDefault();
      scrollInsideFrame(frame, decodedFragment(href));
      return;
    }

    if (isExternalHref(href)) {
      event.preventDefault();
      openInSystemBrowser(href);
      return;
    }

    // Keep the sandboxed document from navigating itself to another page.
    event.preventDefault();
  }

  function attachFrameHandlers(frame) {
    try {
      var doc = frame.contentDocument;
      if (!doc || doc.__littledHandlers) return;
      doc.__littledHandlers = true;
      doc.addEventListener("click", function (event) {
        handleFrameClick(event, frame);
      });
    } catch (error) {
      // Cross-origin frame: links keep their default behaviour.
    }
  }

  function collectFrameHeadings(frame) {
    var headings = [];
    try {
      var doc = frame.contentDocument;
      if (!doc) return headings;
      var nodes = doc.querySelectorAll("h1,h2,h3,h4");
      for (var index = 0; index < nodes.length; index += 1) {
        var node = nodes[index];
        var text = (node.textContent || "").trim();
        if (!text) continue;
        if (!node.id) {
          var base = slugify(text);
          var candidate = base;
          var suffix = 2;
          while (doc.getElementById(candidate)) {
            candidate = base + "-" + suffix;
            suffix += 1;
          }
          node.id = candidate;
        }
        headings.push({
          id: node.id,
          text: text,
          level: Number(node.tagName.slice(1)) || 1
        });
      }
    } catch (error) {
      // Cross-origin frame: no table of contents.
    }
    return headings;
  }

  // Resolves once the sandboxed document is laid out, because the native side
  // needs its headings for the table of contents.
  function renderHtmlDocument(text, generation) {
    var container = contentElement();
    stopFrameObserver();
    container.innerHTML = "";

    return new Promise(function (resolve) {
      var settled = false;
      var frame = document.createElement("iframe");
      frame.className = "html-frame";
      frame.title = "HTML-документ";
      frame.setAttribute("sandbox", "allow-same-origin");
      frame.setAttribute("referrerpolicy", "no-referrer");

      function finish() {
        if (settled) return;
        settled = true;
        if (generation !== state.renderGeneration) {
          // A newer render replaced this document; answer the old call but do
          // not touch the new headings.
          resolve({ headings: [], format: "html" });
          return;
        }
        resizeFrame(frame);
        state.headings = collectFrameHeadings(frame);
        observeFrame(frame);
        attachFrameHandlers(frame);
        applyFrameScheme();
        resolve({ headings: state.headings.slice(), format: "html" });
      }

      frame.addEventListener("load", finish);
      frame.srcdoc = text;
      container.appendChild(frame);
      state.headings = [];
      // srcdoc frames occasionally skip load for empty documents.
      window.setTimeout(finish, 2500);
    });
  }

  // Scrolling the iframe internally would only move its own viewport, so the
  // main window is moved by the frame offset plus the heading offset.
  function scrollToHeading(id) {
    var container = contentElement();
    var frame = container ? container.querySelector("iframe.html-frame") : null;
    if (frame) {
      try {
        var doc = frame.contentDocument;
        var frameTarget = doc && doc.getElementById(id);
        if (frameTarget) {
          scrollInsideFrame(frame, id);
          state.activeHeadingId = id;
          return true;
        }
      } catch (error) {
        // Fall through to the main document.
      }
    }
    var target = document.getElementById(id);
    if (!target) return false;
    scrollToTarget(target);
    state.activeHeadingId = id;
    return true;
  }

  // Called on demand (when the table of contents opens), never on every scroll
  // event. Returns the heading currently above the top of the viewport.
  function getActiveHeadingId() {
    var container = contentElement();
    if (!container) return "";
    var nodes = [];
    var frame = container.querySelector("iframe.html-frame");

    if (frame) {
      try {
        var doc = frame.contentDocument;
        if (!doc) return "";
        var frameTop = frame.getBoundingClientRect().top;
        var frameNodes = doc.querySelectorAll("h1,h2,h3,h4");
        for (var index = 0; index < frameNodes.length; index += 1) {
          var frameNode = frameNodes[index];
          if (!frameNode.id) continue;
          nodes.push({
            id: frameNode.id,
            top: frameTop + frameNode.getBoundingClientRect().top
          });
        }
      } catch (error) {
        return "";
      }
    } else {
      var nodesInDocument = container.querySelectorAll("h1,h2,h3,h4");
      for (var documentIndex = 0; documentIndex < nodesInDocument.length; documentIndex += 1) {
        var node = nodesInDocument[documentIndex];
        if (!node.id) continue;
        nodes.push({ id: node.id, top: node.getBoundingClientRect().top });
      }
    }

    if (nodes.length === 0) return "";
    var threshold = readerScrollMargin();
    var current = nodes[0].id;
    for (var nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
      if (nodes[nodeIndex].top <= threshold) current = nodes[nodeIndex].id;
      else break;
    }
    state.activeHeadingId = current;
    return current;
  }

  // MARK: Public API

  // Applies theme, scheme and font scale in one call, so a fast sequence of
  // setting changes cannot leave the page in a mixed state.
  function applySettings(settings) {
    if (!settings || typeof settings !== "object") return false;
    if (typeof settings.theme === "string") setTheme(settings.theme);
    if (typeof settings.scheme === "string") applyScheme(settings.scheme);
    if (settings.fontScale !== undefined) applyFontScale(settings.fontScale);
    return true;
  }

  // Front matter becomes a native DOM header built with textContent, so values
  // can never act as markup.
  function renderDocumentMeta(meta) {
    if (!meta || typeof meta !== "object") return null;

    var title = typeof meta.title === "string" ? meta.title.trim() : "";
    var properties = Array.isArray(meta.properties) ? meta.properties : [];
    if (!title && properties.length === 0) return null;

    var header = document.createElement("header");
    header.className = "doc-meta";

    if (title) {
      var titleNode = document.createElement("p");
      titleNode.className = "doc-meta-title";
      titleNode.textContent = title;
      header.appendChild(titleNode);
    }

    var visible = [];
    for (var index = 0; index < properties.length; index += 1) {
      var property = properties[index];
      if (!property || typeof property !== "object") continue;
      var label = typeof property.label === "string" ? property.label.trim() : "";
      var value = typeof property.value === "string" ? property.value.trim() : "";
      if (!label || !value) continue;
      visible.push({ label: label, value: value });
    }

    if (visible.length > 0) {
      var list = document.createElement("dl");
      for (var propertyIndex = 0; propertyIndex < visible.length; propertyIndex += 1) {
        var term = document.createElement("dt");
        term.textContent = visible[propertyIndex].label;
        var description = document.createElement("dd");
        description.textContent = visible[propertyIndex].value;
        list.appendChild(term);
        list.appendChild(description);
      }
      header.appendChild(list);
    }

    return header;
  }

  function scrollToTop() {
    try {
      window.scrollTo(0, 0);
    } catch (error) {
      // Some embedded contexts (and DOM test harnesses) do not implement it.
    }
  }

  function render(payload) {
    var data = typeof payload === "string" ? { text: payload } : payload || {};
    var text = typeof data.text === "string" ? data.text : "";
    var format = data.format === "html" ? "html" : "markdown";
    var container = contentElement();
    if (!container) return { headings: [], error: "content element is missing" };

    applySettings(data);
    attachListeners();    startSchemeWatcher();
    setLoading(true);

    state.renderGeneration += 1;
    var generation = state.renderGeneration;

    if (format === "html") {
      container.classList.add("format-html");
      return renderHtmlDocument(text, generation).then(function (result) {
        setLoading(false);
        scrollToTop();
        return result;
      });
    }

    try {
      container.classList.remove("format-html");
      stopFrameObserver();
      if (!text.trim()) {
        container.innerHTML = '<p class="empty">Документ пуст.</p>';
        var emptyMeta = renderDocumentMeta(data.meta);
        if (emptyMeta) container.prepend(emptyMeta);
        state.headings = [];
      } else {
        var rendered = renderMarkdown(text);
        container.innerHTML = rendered.html;
        var metaHeader = renderDocumentMeta(data.meta);
        if (metaHeader) container.prepend(metaHeader);
        state.headings = rendered.headings;
        renderMath(container);
        transformCallouts(container);
        transformTaskLists(container);
        wrapTables(container);
        enhanceImages(container);
      }
      scrollToTop();
      return { headings: state.headings.slice(), format: format };
    } finally {
      setLoading(false);
    }
  }

  // Native bridge entry point: returns JSON so Swift can decode without
  // relying on how JavaScript objects bridge into Swift values.
  function renderJSON(payload) {
    try {
      return Promise.resolve(render(payload)).then(function (result) {
        return JSON.stringify(result);
      });
    } catch (error) {
      return Promise.resolve(
        JSON.stringify({ headings: [], format: "markdown", error: String(error) })
      );
    }
  }

  function init() {
    attachListeners();
    startSchemeWatcher();
    // Follow the system appearance until the native layer asks for a fixed one.
    applyScheme("system");
    applyFontScale(state.fontScale);
    if (document.body) {
      state.theme = document.body.classList.contains("theme-github") ? "github" : "notion";
    }
  }

  function attachListeners() {
    var container = contentElement();
    if (!container || state.listening) return;
    container.addEventListener("click", handleContentClick);
    state.listening = true;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.LittleD = {
    render: render,
    renderJSON: renderJSON,
    setTheme: setTheme,
    setScheme: function (scheme) {
      applyScheme(scheme);
      startSchemeWatcher();
    },
    setFontScale: applyFontScale,
    applySettings: applySettings,
    getTheme: function () {
      return state.theme;
    },
    getFontScale: function () {
      return state.fontScale;
    },
    getHeadings: function () {
      return state.headings.slice();
    },
    getActiveHeadingId: getActiveHeadingId,
    scrollToHeading: scrollToHeading,
    __test: {
      renderMarkdown: renderMarkdown,
      protectCode: protectCode,
      protectMath: protectMath,
      slugify: slugify,
      escapeHtml: escapeHtml,
      collectFrameHeadings: collectFrameHeadings,
      getMarkdown: getMarkdown
    }
  };
})();

# Agent notes

## Build and verify

- Open `LittleD.xcodeproj` in Xcode 26 (iOS 26 SDK). Scheme: `LittleD`; tests: `LittleDTests`. Requires iOS 26 simulator/device; there is no SwiftPM dependency.
- There is no Swift toolchain on the current Windows dev box: source changes are reviewed statically and verified on macOS. Do not claim a build was run unless `xcodebuild` actually ran.
- After adding, renaming or deleting a `.swift` file (app or tests), regenerate the project: `node Scripts/generate-project.mjs`, then `node Scripts/validate-project.mjs`.
- Verify the offline web engine with `node Scripts/verify-web.mjs` after touching `Resources/Web` or vendored assets.
- Run renderer edge-case tests with `npm ci && npm test` (jsdom) after touching `renderer.js`.
- Regenerate the GBox app source with `node Scripts/generate-gbox-repo.mjs`; validate it offline with `node Scripts/generate-gbox-repo.mjs --check --require-icon`; generator tests run with `npm run test:gbox`.
- Validate `Info.plist` with `python -c "import plistlib; plistlib.load(open('LittleD/Info.plist','rb'))"`.
- `LittleDUITests` captures screenshots; CI exports them from the `.xcresult` and publishes the **LittleD-screenshots** artifact.
- CI (`.github/workflows/ci.yml`) runs static checks on Ubuntu, then Xcode 26 tests/screenshots on `macos-26`. Releases are tag-driven (`v1.2.3`) via `release.yml` and `Scripts/versioning.mjs`.
- Release builds override `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in the generator environment; local runs use `1.0` / `1`.
- `Resources/Web` is copied into the app bundle as `Web/` by the "Copy Web Resources" shell phase. Do not add it to Copy Bundle Resources; that would duplicate and flatten it.

## Conventions

- Swift 6 language mode, strict concurrency. UI code is main-actor isolated; file-system work goes through `nonisolated static` helpers called from `Task.detached`.
- No third-party Swift packages. Web libraries must be vendored into `Resources/Web` and work fully offline (versions in `Resources/Web/VENDORS.md`).
- Document text crosses into JavaScript only as data: `window.LittleD.render({ text, format, theme, scheme })` via `callAsyncJavaScript`. Never interpolate document text into a script string. Rendered markdown is sanitized with DOMPurify; HTML documents render in a sandboxed iframe.
- Keep only `.woff2` KaTeX fonts; `katex.min.css` resolves `fonts/*.woff2` relative to itself.
- Glass chrome only: Liquid Glass belongs to navigation/controls, never to the document surface.
- User-facing strings are Russian; identifiers and comments are English.
- Public entry points of `LibraryStore` throw `LibraryError`; callers present `localizedDescription`.
- Bundled assets are resolved through `WebResources.url(for:)`, which tolerates both `Web/` and flat bundle layouts.
- `docs/gbox-repo.json` is generated from GitHub Releases by `Scripts/generate-gbox-repo.mjs` (GBox source format 1.1.2, one entry per channel: `LittleD` stable, `LittleD Beta` prereleases) and is never hand-edited. `release.yml` regenerates and commits it back to `main` with `[skip ci]`; GBox fetches the JSON and `docs/gbox-icon.png` through `raw.githubusercontent.com`, so links stay absolute.

## Layout

```
LittleD/App           App entry, AppDelegate, OpenURLInbox
LittleD/Models        DocumentFile, DocumentFormat, HeadingItem, ReaderTheme, ReaderScheme, ReaderSettings, UTType
LittleD/Services      LibraryStore, LibraryError, QuartoPreprocessor, WebResources, ReaderNavigationDecider,
                      DocumentTextDecoder, ReaderDocumentLoader, ReaderPageError
LittleD/Views         Library (LibraryView, DocumentPickerView), Reader (ReaderView, ReaderPageModel,
                      TableOfContentsSheet, ReaderSettingsSheet)
LittleDTests          Swift Testing: QuartoPreprocessor, ReaderSettings, DocumentTextDecoder, ReaderDocumentLoader
LittleDUITests        XCUITest screenshots for CI
Resources/Web         template.html, renderer.js, css themes, vendor JS, DemoFiles
Scripts               project generator, validators, icon generator, versioning, GBox source
Scripts/ci            Xcode/simulator selection, screenshot export, job summary
docs                  generated GBox app source (gbox-repo.json) and its icon
.github/workflows     ci.yml, release.yml
```

## Reader screen

- The reader is WebKit for SwiftUI: a `WebPage` per document, `WebView(page)` on screen, and a `ReaderNavigationDecider` supplied at page creation.
- `ReaderPageModel` loads `Web/template.html` through `page.load(URLRequest(url:))`; the template's file URL is the document base URL, so `vendor/`, `css/` and KaTeX `fonts/` resolve relative to the bundled `Web/` directory offline.
- The document payload is `{ text, format, theme, scheme, fontScale, meta }` passed as `callJavaScript` arguments to `LittleD.renderJSON(payload)`; `renderJSON` resolves only after an HTML iframe has laid out, so headings are available immediately. Quarto front matter travels in `meta` and becomes a text-only header created with `textContent`.
- `LittleD.getActiveHeadingId()` is called when the TOC sheet opens (not on scroll events); `LittleD.setFontScale(scale)` applies A-/A+ without a reload; theme and scheme use `setTheme`/`setScheme`. Rapid changes go through `LittleD.applySettings({ theme, scheme, fontScale })` and converge to the last value.
- `http`, `https`, `mailto` and `tel` navigations are cancelled by the policy and opened through SwiftUI's `openURL`; `file` and `about` stay in the page; `#` anchors scroll inside the document or its HTML iframe.
- HTML documents keep their own typography and colour; the A-/A+ scale and Notion/GitHub themes apply to Markdown and Quarto.
- The toolbar shares the original file (`ShareLink`); reader settings show the document format, size and modification date.
- `ReaderDocumentLoader` decodes UTF-8/UTF-16/Latin-1 and checks task cancellation before reading, after reading and after preprocessing; a cancelled load never publishes text.
- The reading surface scrolls vertically only, and three pieces hold that: `overflow-x: clip` on `html`/`body` in `base.css` (not `hidden`: `clip` keeps the viewport from becoming a horizontal scroll container), `max-width: 100%` on wide blocks with their own `overflow-x: auto` (`pre`, `.table-scroll`, `.ld-math-display`), and `.scrollBounceBehavior(.basedOnSize, axes: .horizontal)` on the `WebView`. Without all three the text drifted sideways on device during vertical scrolling.

## Library screen

- Files are imported through `DocumentPickerView`, a `UIViewControllerRepresentable` around `UIDocumentPickerViewController(forOpeningContentTypes:asCopy: true)` presented in a `.sheet`. SwiftUI's `.fileImporter` left the picker's «Открыть» button inert on iOS 26 (the sheet never closed and nothing was imported), so do not go back to it.
- The picker accepts `UTType.readerImportableTypes`, which includes `.data` so provider copies of `.qmd`/`.md` the system has not typed still appear; `DocumentFormat(url:)` validates the extension again before `LibraryStore.importFile(at:)` copies the file into `Documents/Library`.


## Web engine contract

- `template.html` loads Bootstrap-order scripts: markdown-it, highlight.js, DOMPurify, KaTeX, then `renderer.js`.
- `renderer.js` exposes `LittleD.render`, `renderJSON`, `setTheme`, `setScheme`, `setFontScale`, `applySettings`, `getHeadings`, `getActiveHeadingId`, `scrollToHeading`; `render` returns `{ headings, format }` where headings are `{ id, text, level }` limited to h1–h4. Heading ids keep Cyrillic letters, drop quotes/emoji, and receive a numeric suffix when duplicated.
- Quarto callouts are normalized by `QuartoPreprocessor` into GitHub alerts (`> [!NOTE]`), which the renderer turns into themed callout cards.
- HTML documents render in a sandboxed `srcdoc` iframe; heading collection, active-heading lookup and `scrollIntoView` offsets cross into `iframe.contentDocument`, and the frame height tracks its content so the main document scrolls as one.
- External links in Markdown and inside the HTML iframe are routed through the navigation policy, never through the page itself.

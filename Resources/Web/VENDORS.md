# Vendored web libraries

All files are served from the app bundle. Nothing is loaded from the network at
runtime, so the reader works fully offline.

| Library | Version | Files | License |
| --- | --- | --- | --- |
| markdown-it | 14.1.0 | `vendor/markdown-it.min.js` | MIT |
| highlight.js | 11.11.1 (cdn-release common build) | `vendor/highlight.min.js` | BSD-3-Clause |
| KaTeX | 0.16.22 | `vendor/katex/katex.min.js`, `vendor/katex/katex.min.css`, `vendor/katex/fonts/*.woff2` | MIT |
| DOMPurify | 3.2.6 | `vendor/dompurify.min.js` | Apache-2.0 OR MPL-2.0 |

## KaTeX fonts

`katex.min.css` references `fonts/KaTeX_*.woff2` relative to the CSS file. Only
the 20 `.woff2` files are vendored, and the stylesheet is trimmed to woff2-only
`@font-face` declarations so no request can target a missing `.woff`/`.ttf`
fallback. `Scripts/verify-web.mjs` checks that every font reference resolves on
disk and that the folder contains nothing but `.woff2`.

## Upgrade notes

1. Replace the files above with the same paths from the official dist builds
   (`cdn.jsdelivr.net/npm/<package>@<version>/dist/...` for markdown-it, KaTeX
   and DOMPurify; `cdn.jsdelivr.net/gh/highlightjs/cdn-release@<version>/build/highlight.min.js`
   for highlight.js).
2. Copy every `.woff2` referenced by `katex.min.css` into `vendor/katex/fonts/`
   and strip the `.woff`/`.ttf` fallbacks from the stylesheet.
3. Run `node Scripts/verify-web.mjs`.

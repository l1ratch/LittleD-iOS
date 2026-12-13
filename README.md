# LittleD

[![CI](https://github.com/l1ratch/LittleD-iOS/actions/workflows/ci.yml/badge.svg)](https://github.com/l1ratch/LittleD-iOS/actions/workflows/ci.yml)

Нативное офлайн-приложение для iOS 26 для чтения `.md`, `.qmd` (Quarto) и `.html` с типографикой уровня Notion / GitHub и Liquid Glass в интерфейсе.

> Статус: **Этап 4 из 4** — добавлены edge-case-тесты, устойчивое декодирование, отмена загрузки, ShareLink, CI на macOS 26 с unit/UI-тестами и скриншотами, релиз по тегам.

## Требования

- Xcode 26 или новее (iOS 26 SDK)
- iOS 26.0+ (iPhone, адаптация под iPad)
- Node.js нужен только для вспомогательных скриптов (`Scripts/`), приложение от него не зависит

## Запуск

1. Откройте `LittleD.xcodeproj`.
2. Выберите схему **LittleD**, симулятор iPhone с iOS 26.
3. Запустите (`⌘R`). Для установки на устройство выберите свою команду в *Signing & Capabilities*.

При первом запуске библиотека создаётся в `Documents/Library` и заполняется тремя демо-файлами: `demo.md`, `demo.qmd`, `demo.html`.

## Проверка этапа 3

- `⌘R`, затем откройте `demo.md`, `demo.qmd` и `demo.html` из библиотеки. Документ рисует офлайн-движок; снизу плавают стеклянные кнопки A−/A+, «Содержание» и «Оформление».
- `demo.md`/`demo.qmd`: проверьте темы Notion/GitHub, светлую/тёмную схему, масштаб текста, подсветку кода, KaTeX, callouts и копирование блоков. Внешняя ссылка открывается в Safari, якорная — плавно прокручивает документ.
- `demo.html`: собственные стили документа сохранены, высота iframe совпадает с контентом, заголовки h1–h4 попадают в шторку, а якорные и внешние ссылки работают так же, как в Markdown.
- Шторка «Содержание» при открытии запрашивает текущий заголовок (`getActiveHeadingId`) и прокручивает список к нему; выбор пункта закрывает шторку и плавно ведёт к разделу.
- `⌘U` запускает **LittleDTests**: `QuartoPreprocessor` (frontmatter, callouts, чанки), `ReaderSettings`, `DocumentTextDecoder` (UTF-8/UTF-16/BOM/Latin-1) и `ReaderDocumentLoader` (пустой файл, Quarto, отмена).
- `node Scripts/verify-web.mjs` проверяет ассеты, синтаксис `renderer.js`, шрифты KaTeX и наличие всех entry points, которые вызывает Swift.

## Проверка этапа 4

- Кириллица, кавычки, эмодзи и дублирующиеся «Выводы» получают уникальные `id`; `LittleD.scrollToHeading` принимает их как данные и не ломает JavaScript. Это покрыто `npm test`.
- `npm test` (jsdom) прогоняет 7 edge-case-тестов: кириллица/дубликаты, пустой документ, попытка XSS, `applySettings`, заголовки iframe, 1200 заголовков, пустой HTML.
- На экране чтения кнопка **Поделиться** отдаёт оригинал файла, а в «Оформлении» видны формат, размер и дата.
- Битый или нечитаемый файл показывает карточку ошибки, пустой — «Документ пуст.», UTF-16/UTF-8 BOM/Latin-1 декодируются, отменённая загрузка не публикует устаревший текст.
- Быстрые переключения темы/схемы/масштаба сходятся к последнему значению: `LittleD.applySettings` вызывается одной операцией и повторяется при гонке.

## Установка через GBox

Готовые сборки лежат в [GitHub Releases](https://github.com/l1ratch/LittleD-iOS/releases). Чтобы ставить и обновлять их с iPhone через [GBox](https://gbox.run), добавьте постоянную ссылку на источник приложений:

```
https://raw.githubusercontent.com/l1ratch/LittleD-iOS/main/docs/gbox-repo.json
```

- В GBox: **Источники** → **+** → вставьте ссылку → добавьте. Появятся **LittleD** (стабильные сборки) и **LittleD Beta** (пререлизы); при обновлении релиза GBox предложит новую версию.
- Скачивание идёт напрямую из Releases (`LittleD-<version>.ipa`), подпись — вашим сертификатом внутри GBox.
- Источник собирает `Scripts/generate-gbox-repo.mjs`: берёт последний стабильный и последний beta-релиз, `.ipa`-ассет, его размер и дату, иконку из репозитория. После каждой публикации `release.yml` перегенерирует `docs/gbox-repo.json` и коммитит его в `main` (`[skip ci]`), поэтому ссылка не меняется.

## CI и релизы

- `.github/workflows/ci.yml`: на `ubuntu-latest` проверяются синхронность генератора (`git diff --exit-code`), `validate-project`, `verify-web`, `Info.plist`, jsdom-тесты, GBox-источник и парсер тегов. На `macos-26` выбирается Xcode 26, iPhone-симулятор iOS 26, запускаются `LittleDTests` и `LittleDUITests`, скриншоты экспортируются в артефакт **LittleD-screenshots** и встраиваются в Job Summary.
- `.github/workflows/release.yml`: тег `v1.2.3` (или `v1.2.3-beta.1`) задаёт `MARKETING_VERSION`, build — `CURRENT_PROJECT_VERSION`; собирается неподписанный IPA, публикуется GitHub Release и обновляется GBox-источник в `main`.
- `LittleDUITests` снимает: библиотеку, `demo.md` в Notion/GitHub × светлой/тёмной, TOC, `demo.qmd` и `demo.html`.

## Что умеет web-движок

- **Безопасный вход**: документ передаётся объектом `{ text, format, theme, scheme, fontScale }` в `window.LittleD.renderJSON(payload)`; сырая строка документа никогда не вставляется в JavaScript-код. Разметка проходит через DOMPurify, HTML-документы открываются в песочнице `sandbox="allow-same-origin"` без скриптов.
- **Markdown**: GFM-таблицы, списки задач, зачёркивание, автоссылки, типографика; заголовки получают якоря и собираются в TOC.
- **Quarto**: YAML-frontmatter становится карточкой метаданных над документом (title, author, date, tags); callouts превращаются в карточки с иконками, `{python}`/`{r}`-чанки — в блоки кода с языком, строки `#| ...` отбрасываются.
- **Код**: подсветка highlight.js, кнопка «Копировать» у каждого блока, светлая и тёмная палитры через `prefers-color-scheme`.
- **Математика**: KaTeX с офлайн-шрифтами `.woff2`; поддержаны `$...$`, `$$...$$`, `\(...\)` и `\[...\]`, математика внутри кода не трогается.
- **Темы**: Notion и GitHub, каждая в светлом и тёмном варианте; схема «как в системе» слушает смену темы без перезагрузки.

## Структура

```
LittleD/
  App/            точка входа, AppDelegate, очередь открытых URL
  Models/         DocumentFile, DocumentFormat, HeadingItem, ReaderTheme, ReaderScheme, ReaderSettings, UTType
  Services/       LibraryStore, QuartoPreprocessor, WebResources, ReaderNavigationDecider,
                  DocumentTextDecoder, ReaderDocumentLoader, ReaderPageError
  Views/
    Library/      LibraryView, DocumentRow
    Reader/       ReaderView, ReaderPageModel, TableOfContentsSheet, ReaderSettingsSheet
  Resources/      Assets.xcassets, Info.plist
LittleDTests/     Swift Testing: QuartoPreprocessor, ReaderSettings, decoding, loader
LittleDUITests/   XCUITest: скриншоты ключевых экранов для CI
Resources/Web/    web-движок и демо-файлы (копируется в бандл как Web/)
  template.html   каркас страницы
  renderer.js     markdown -> HTML, callouts, код, математика, TOC, масштаб шрифта
  css/            base.css, theme-notion.css, theme-github.css
  vendor/         markdown-it, highlight.js, KaTeX, DOMPurify (см. VENDORS.md)
Scripts/          генератор Xcode-проекта, валидаторы, иконка, versioning, GBox-источник
Scripts/ci/       выбор Xcode/симулятора, экспорт скриншотов, Job Summary
docs/             gbox-repo.json и иконка — источник приложений для GBox
.github/          ci.yml и release.yml
```

`Resources/Web` копируется в бандл отдельной фазой **Copy Web Resources**, поэтому структура папок сохраняется (`Web/template.html`, `Web/DemoFiles/...`). `WebResources` умеет находить ассеты и при плоской укладке.

## Вспомогательные скрипты

```bash
node Scripts/generate-project.mjs   # пересобрать LittleD.xcodeproj после добавления Swift-файлов
node Scripts/validate-project.mjs   # проверить целостность project.pbxproj и таргетов
node Scripts/verify-web.mjs         # проверить web-ассеты и шрифты KaTeX
npm test                            # jsdom edge-case-тесты renderer.js
node Scripts/versioning.mjs resolve --tag v1.2.3 --build 42
node Scripts/make-icon.mjs          # перерисовать иконку 1024×1024
node Scripts/generate-gbox-repo.mjs # пересобрать docs/gbox-repo.json из GitHub Releases
npm run test:gbox                   # тесты генератора GBox-источника
node Scripts/generate-gbox-repo.mjs --check --require-icon  # проверить JSON и иконку
```

Проект использует классический `objectVersion 56` и явные ссылки на файлы, поэтому после добавления новых `.swift` в приложение или тесты запустите генератор, затем валидатор.

## Идентификаторы

- Bundle ID: `com.l1ratch.littled`
- UTI Quarto: `com.l1ratch.littled.quarto` (`.qmd`)

## Дорожная карта

1. **Этап 1 — каркас и библиотека** ✅
2. **Этап 2 — QuartoPreprocessor + offline web-движок (markdown-it, highlight.js, KaTeX, темы)** ✅
3. **Этап 3 — ReaderView, WebKit, Liquid Glass-контролы, TOC** ✅
4. **Этап 4 — полировка, edge-cases, CI/CD и скриншоты** ✅

import Foundation
import XCTest

/// Captures the key reader screens for CI artifacts.
///
/// The screenshots are added as always-kept `XCTAttachment`s, exported from the
/// `.xcresult` bundle by the GitHub Actions workflow.
final class LittleDUITests: XCTestCase {
    @MainActor
    func testCaptureReaderScreenshots() throws {
        continueAfterFailure = false

        let app = XCUIApplication()
        app.launch()

        // 1. Library
        let markdownRow = element("document-row-demo.md", in: app)
        XCTAssertTrue(markdownRow.waitForExistence(timeout: 30), "demo files must be seeded")
        attach("01-library", app: app)

        // 2. demo.md: Notion light, GitHub dark, Notion dark, GitHub light
        openDocument("document-row-demo.md", marker: "Быстрый старт", app: app)
        attach("02-markdown-notion-light", app: app)

        applyTheme("GitHub", scheme: "Тёмная", app: app)
        attach("03-markdown-github-dark", app: app)

        applyTheme("Notion", scheme: "Тёмная", app: app)
        attach("04-markdown-notion-dark", app: app)

        applyTheme("GitHub", scheme: "Светлая", app: app)
        attach("05-markdown-github-light", app: app)

        // 3. Table of contents over the document
        tap("reader-toc", app: app)
        XCTAssertTrue(app.navigationBars["Содержание"].waitForExistence(timeout: 10))
        Thread.sleep(forTimeInterval: 0.8)
        attach("06-table-of-contents", app: app)
        tap("toc-done", app: app)

        // 4. demo.qmd: frontmatter, callouts, KaTeX
        backToLibrary(app: app)
        openDocument("document-row-demo.qmd", marker: "О документе", app: app)
        attach("07-quarto", app: app)

        let formulas = app.webViews.staticTexts["Формулы"]
        for _ in 0..<10 {
            if formulas.exists && formulas.isHittable { break }
            app.swipeUp()
        }
        Thread.sleep(forTimeInterval: 0.5)
        attach("08-quarto-math", app: app)

        // 5. demo.html
        backToLibrary(app: app)
        openDocument("document-row-demo.html", marker: "Документ со своими стилями", app: app)
        attach("09-html", app: app)
    }

    // MARK: - Actions

    @MainActor
    private func openDocument(
        _ identifier: String,
        marker: String,
        app: XCUIApplication
    ) {
        let row = element(identifier, in: app)
        XCTAssertTrue(row.waitForExistence(timeout: 15), "missing library row \(identifier)")
        row.tap()

        let webView = app.webViews.firstMatch
        XCTAssertTrue(webView.waitForExistence(timeout: 30), "web content did not appear")
        _ = app.webViews.staticTexts[marker].waitForExistence(timeout: 10)
        Thread.sleep(forTimeInterval: 1.0)
    }

    @MainActor
    private func backToLibrary(app: XCUIApplication) {
        let back = app.navigationBars.buttons["Библиотека"]
        if back.waitForExistence(timeout: 3) {
            back.tap()
        } else {
            app.navigationBars.buttons.element(boundBy: 0).tap()
        }
        XCTAssertTrue(element("document-row-demo.md", in: app).waitForExistence(timeout: 15))
    }

    @MainActor
    private func applyTheme(_ theme: String, scheme: String, app: XCUIApplication) {
        tap("reader-settings", app: app)
        XCTAssertTrue(app.navigationBars["Оформление"].waitForExistence(timeout: 10))

        selectSegment("settings-theme", option: theme, app: app)

        // The scheme picker sits below the fold at the medium detent.
        let schemePicker = app.segmentedControls["settings-scheme"]
        for _ in 0..<4 {
            if schemePicker.exists && schemePicker.isHittable {
                break
            }
            app.swipeUp()
        }
        selectSegment("settings-scheme", option: scheme, app: app)

        tap("settings-done", app: app)
        Thread.sleep(forTimeInterval: 0.8)
    }

    @MainActor
    private func selectSegment(_ identifier: String, option: String, app: XCUIApplication) {
        let picker = app.segmentedControls[identifier]
        if picker.waitForExistence(timeout: 3) {
            picker.buttons[option].tap()
            return
        }

        let button = app.buttons[option].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 3), "missing option \(option)")
        button.tap()
    }

    @MainActor
    private func tap(_ identifier: String, app: XCUIApplication) {
        let control = element(identifier, in: app)
        XCTAssertTrue(control.waitForExistence(timeout: 10), "missing control \(identifier)")
        control.tap()
    }

    @MainActor
    private func element(_ identifier: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }

    @MainActor
    private func attach(_ name: String, app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}

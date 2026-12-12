import Foundation
import Observation
import WebKit

/// Owns the WebKit page for one document and bridges Swift to `renderer.js`.
///
/// Document text only ever crosses into JavaScript as an argument object, and
/// every call goes through `page.callJavaScript` / `LittleD.renderJSON`.
@MainActor
@Observable
final class ReaderPageModel {
    let document: DocumentFile
    let page: WebPage

    private(set) var headings: [HeadingItem] = []
    private(set) var activeHeadingID: String?
    private(set) var isLoading = true
    private(set) var isReady = false
    private(set) var errorMessage: String?

    private let navigationDecider: ReaderNavigationDecider
    @ObservationIgnored private var hasStartedLoading = false
    @ObservationIgnored private var settingsGeneration = 0
    @ObservationIgnored private var currentTheme: ReaderTheme = .notion
    @ObservationIgnored private var currentScheme: ReaderScheme = .system
    @ObservationIgnored private var currentFontScale = ReaderSettings.defaultFontScale

    init(document: DocumentFile) {
        self.document = document

        let decider = ReaderNavigationDecider()
        self.navigationDecider = decider

        var configuration = WebPage.Configuration()
        configuration.websiteDataStore = .nonPersistent()

        // Loading `Web/template.html` makes its file URL the document base URL,
        // so every relative asset (CSS, vendor JS, KaTeX woff2 fonts) resolves
        // inside the bundled Web/ directory while offline.
        self.page = WebPage(configuration: configuration, navigationDecider: decider)
    }

    // MARK: - Loading

    /// Links rejected by the navigation policy are opened through this action,
    /// which the view supplies from SwiftUI's environment.
    func setExternalURLOpener(_ opener: @escaping @MainActor (URL) -> Void) {
        navigationDecider.openExternalURL = opener
    }

    func loadIfNeeded(theme: ReaderTheme, scheme: ReaderScheme, fontScale: Double) async {
        guard !hasStartedLoading else { return }
        hasStartedLoading = true
        isLoading = true
        errorMessage = nil
        currentTheme = theme
        currentScheme = scheme
        currentFontScale = ReaderSettings.clampedFontScale(fontScale)
        defer { isLoading = false }

        do {
            try await loadTemplate()
            try Task.checkCancellation()

            let loaded = try await ReaderDocumentLoader.load(
                at: document.url,
                format: document.format
            )
            try Task.checkCancellation()

            let result = try await render(
                loaded,
                theme: currentTheme,
                scheme: currentScheme,
                fontScale: currentFontScale
            )
            try Task.checkCancellation()

            headings = result.headings
            isReady = true
            await syncSettings()
        } catch is CancellationError {
            // The reader went away or another document replaced this one.
        } catch {
            guard !Task.isCancelled else { return }
            errorMessage = (error as? ReaderPageError)?.localizedDescription
                ?? error.localizedDescription
        }
    }

    private func loadTemplate() async throws {
        guard let templateURL = WebResources.url(for: "template.html") else {
            throw ReaderPageError.missingWebEngine
        }

        do {
            for try await event in page.load(URLRequest(url: templateURL)) {
                if case .finished = event { return }
            }
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw ReaderPageError.webEngineFailed
        }
    }

    private struct RenderResult: Decodable, Sendable {
        let headings: [HeadingItem]
        let format: String?
    }

    private func render(
        _ loaded: ReaderDocumentLoader.LoadedDocument,
        theme: ReaderTheme,
        scheme: ReaderScheme,
        fontScale: Double
    ) async throws -> RenderResult {
        let payload: [String: Any] = [
            "text": loaded.text,
            "format": loaded.format.isMarkdownFamily ? "markdown" : "html",
            "theme": theme.rawValue,
            "scheme": scheme.rawValue,
            "fontScale": ReaderSettings.clampedFontScale(fontScale),
            "meta": documentMeta(from: loaded.frontMatter)
        ]

        let output = try await page.callJavaScript(
            "return window.LittleD.renderJSON(payload);",
            arguments: ["payload": payload]
        )

        guard let json = output as? String, let data = json.data(using: .utf8) else {
            throw ReaderPageError.rendererUnavailable
        }
        return try JSONDecoder().decode(RenderResult.self, from: data)
    }

    /// Front matter is rendered by the web engine as text nodes, never as HTML.
    private func documentMeta(
        from frontMatter: QuartoPreprocessor.FrontMatter
    ) -> [String: Any] {
        var meta: [String: Any] = [:]
        if let title = frontMatter.title {
            meta["title"] = title
        }
        let properties = frontMatter.displayProperties
        if !properties.isEmpty {
            meta["properties"] = properties.map { property in
                ["label": property.label, "value": property.value]
            }
        }
        return meta
    }

    // MARK: - Live settings

    func applyTheme(_ theme: ReaderTheme) async {
        currentTheme = theme
        settingsGeneration += 1
        await syncSettings()
    }

    func applyScheme(_ scheme: ReaderScheme) async {
        currentScheme = scheme
        settingsGeneration += 1
        await syncSettings()
    }

    func applyFontScale(_ scale: Double) async {
        currentFontScale = ReaderSettings.clampedFontScale(scale)
        settingsGeneration += 1
        await syncSettings()
    }

    /// Applies the latest theme, scheme and font scale as one JavaScript call.
    /// If a newer change arrived while the call was in flight, the loop applies
    /// it again, so rapid A+/theme taps always converge on the last value.
    private func syncSettings() async {
        guard isReady else { return }
        let generation = settingsGeneration
        let settings: [String: Any] = [
            "theme": currentTheme.rawValue,
            "scheme": currentScheme.rawValue,
            "fontScale": ReaderSettings.clampedFontScale(currentFontScale)
        ]

        _ = try? await page.callJavaScript(
            "window.LittleD.applySettings(settings);",
            arguments: ["settings": settings]
        )

        if generation != settingsGeneration {
            await syncSettings()
        }
    }

    // MARK: - Table of contents

    /// Queried when the table of contents opens; scroll events never cross into
    /// Swift.
    @discardableResult
    func refreshActiveHeading() async -> String? {
        guard isReady else { return nil }

        let value = try? await page.callJavaScript(
            "return window.LittleD.getActiveHeadingId();"
        )
        let id = value as? String
        activeHeadingID = (id?.isEmpty == false) ? id : nil
        return activeHeadingID
    }

    func scroll(to heading: HeadingItem) async {
        guard isReady else { return }
        _ = try? await page.callJavaScript(
            "return window.LittleD.scrollToHeading(id);",
            arguments: ["id": heading.id]
        )
        activeHeadingID = heading.id
    }
}

import Foundation

/// The two bundled reading styles. Switching calls
/// `LittleD.setTheme(rawValue)` without reloading the page.
enum ReaderTheme: String, CaseIterable, Identifiable, Sendable {
    case notion
    case github

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .notion: "Notion"
        case .github: "GitHub"
        }
    }

    var symbolName: String {
        switch self {
        case .notion: "square.grid.2x2"
        case .github: "chevron.left.forwardslash.chevron.right"
        }
    }

    /// File name inside `Resources/Web/css`.
    var cssResourceName: String {
        switch self {
        case .notion: "css/theme-notion.css"
        case .github: "css/theme-github.css"
        }
    }

    /// Key persisted with `@AppStorage`.
    static let storageKey = "reader.theme"
}

import Foundation
import UniformTypeIdentifiers

/// The document flavours LittleD can render.
enum DocumentFormat: String, Codable, CaseIterable, Sendable, Identifiable {
    case markdown
    case quarto
    case html

    var id: String { rawValue }

    init?(fileExtension: String) {
        switch fileExtension.lowercased() {
        case "md", "markdown", "mdown", "mkd", "mkdn", "mdwn":
            self = .markdown
        case "qmd":
            self = .quarto
        case "html", "htm", "xhtml":
            self = .html
        default:
            return nil
        }
    }

    init?(url: URL) {
        let ext = url.pathExtension
        guard !ext.isEmpty else { return nil }
        self.init(fileExtension: ext)
    }

    /// Short label shown in the library badge.
    var badge: String {
        switch self {
        case .markdown: "MD"
        case .quarto: "QMD"
        case .html: "HTML"
        }
    }

    var displayName: String {
        switch self {
        case .markdown: "Markdown"
        case .quarto: "Quarto"
        case .html: "HTML"
        }
    }

    /// Extension used when a document is renamed without one.
    var canonicalExtension: String {
        switch self {
        case .markdown: "md"
        case .quarto: "qmd"
        case .html: "html"
        }
    }

    var symbolName: String {
        switch self {
        case .markdown: "text.alignleft"
        case .quarto: "doc.richtext"
        case .html: "chevron.left.forwardslash.chevron.right"
        }
    }

    /// Markdown and Quarto share the Markdown -> HTML pipeline.
    var isMarkdownFamily: Bool {
        self != .html
    }
}

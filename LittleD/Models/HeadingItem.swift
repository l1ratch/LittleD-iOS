import Foundation

/// A heading collected from the rendered document by `renderer.js`.
struct HeadingItem: Identifiable, Hashable, Codable, Sendable {
    let id: String
    let text: String
    let level: Int

    /// Zero based depth used for indentation in the table of contents.
    var indentLevel: Int {
        max(0, min(level, 4) - 1)
    }
}

import Foundation

/// A document stored inside `Documents/Library`.
struct DocumentFile: Identifiable, Hashable, Sendable {
    let fileName: String
    let format: DocumentFormat
    let modifiedAt: Date
    let sizeBytes: Int64
    let url: URL

    /// The file name is a stable identity for the lifetime of a list refresh.
    var id: String { fileName }

    /// Human readable name without the extension.
    var title: String {
        let base = (fileName as NSString).deletingPathExtension
        return base.isEmpty ? fileName : base
    }

    var formattedSize: String {
        sizeBytes.formatted(.byteCount(style: .file))
    }

    var formattedModifiedDate: String {
        modifiedAt.formatted(
            Date.FormatStyle(
                date: .abbreviated,
                time: .shortened,
                locale: Locale(identifier: "ru_RU")
            )
        )
    }

    var accessibilityDescription: String {
        "\(title), \(format.displayName), \(formattedSize), изменён \(formattedModifiedDate)"
    }
}

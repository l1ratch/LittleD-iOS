import Foundation

/// Reads and preprocesses a library document off the main actor.
///
/// The loader has explicit cancellation points: when the reader disappears or
/// another document is opened, a cancelled task stops before reading, after
/// reading and after preprocessing instead of publishing stale text.
enum ReaderDocumentLoader {
    struct LoadedDocument: Sendable, Equatable {
        let text: String
        let format: DocumentFormat
        let frontMatter: QuartoPreprocessor.FrontMatter
        let warnings: [String]

        var isEmpty: Bool {
            text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    static func load(at url: URL, format: DocumentFormat) async throws -> LoadedDocument {
        try Task.checkCancellation()

        let result = await Task.detached(priority: .userInitiated) { () -> LoadedDocument? in
            guard !Task.isCancelled else { return nil }
            guard let data = try? Data(contentsOf: url) else { return nil }
            guard let source = DocumentTextDecoder.decode(data) else { return nil }
            guard !Task.isCancelled else { return nil }

            let output = QuartoPreprocessor.preprocess(source, format: format)
            return LoadedDocument(
                text: output.markdown,
                format: format,
                frontMatter: output.frontMatter,
                warnings: output.warnings
            )
        }.value

        try Task.checkCancellation()
        guard let result else { throw ReaderPageError.unreadableDocument }

        if !result.warnings.isEmpty {
            NSLog("LittleD: document warnings: \(result.warnings.joined(separator: " | "))")
        }
        return result
    }
}

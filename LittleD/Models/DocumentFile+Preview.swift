import Foundation

extension DocumentFile {
    /// Fixture for `#Preview` blocks; points at a file that does not have to exist.
    static func preview(fileName: String, format: DocumentFormat) -> DocumentFile {
        DocumentFile(
            fileName: fileName,
            format: format,
            modifiedAt: Date().addingTimeInterval(-3600),
            sizeBytes: 18_432,
            url: URL(fileURLWithPath: "/tmp/\(fileName)")
        )
    }
}

import UniformTypeIdentifiers

extension UTType {
    /// Quarto documents. The identifier is exported by the app and declared in
    /// `Info.plist`, conforming to `public.plain-text`.
    static let quartoDocument = UTType(exportedAs: "com.l1ratch.littled.quarto", conformingTo: .plainText)

    /// `net.daringfireball.markdown` is not exposed as a static constant on iOS,
    /// so resolve it by identifier and fall back to plain text.
    static let markdownDocument = UTType("net.daringfireball.markdown") ?? .plainText

    /// Types offered by the document picker. `.data` is the broadest file type,
    /// so a provider copy the system has not typed yet (Quarto's `.qmd` above
    /// all) still appears in the picker; the extension is validated again on
    /// import, and anything unsupported is rejected there with a clear message.
    static var readerImportableTypes: [UTType] {
        [.markdownDocument, .quartoDocument, .html, .plainText, .data]
    }
}

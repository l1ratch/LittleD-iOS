import UniformTypeIdentifiers

extension UTType {
    /// Quarto documents. The identifier is exported by the app and declared in
    /// `Info.plist`, conforming to `public.plain-text`.
    static let quartoDocument = UTType(exportedAs: "com.l1ratch.littled.quarto", conformingTo: .plainText)

    /// `net.daringfireball.markdown` is not exposed as a static constant on iOS,
    /// so resolve it by identifier and fall back to plain text.
    static let markdownDocument = UTType("net.daringfireball.markdown") ?? .plainText

    /// Types offered by the document picker. The extension is validated again
    /// on import, because some providers hand out `.md` files as plain text.
    static var readerImportableTypes: [UTType] {
        [.quartoDocument, .markdownDocument, .html, .plainText]
    }
}

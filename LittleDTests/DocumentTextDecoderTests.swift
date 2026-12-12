import Foundation
import Testing
@testable import LittleD

@Suite("Document text decoding")
struct DocumentTextDecoderTests {
    @Test("Empty data becomes an empty document")
    func decodesEmptyData() {
        #expect(DocumentTextDecoder.decode(Data()) == "")
    }

    @Test("UTF-8 Cyrillic and emoji")
    func decodesUTF8() {
        let text = "Привет, мир 📚 — «ёлка»"
        #expect(DocumentTextDecoder.decode(Data(text.utf8)) == text)
    }

    @Test("UTF-8 byte order mark is stripped")
    func stripsUTF8ByteOrderMark() {
        var data = Data([0xEF, 0xBB, 0xBF])
        data.append(Data("Привет".utf8))
        #expect(DocumentTextDecoder.decode(data) == "Привет")
    }

    @Test("UTF-16 little endian with BOM")
    func decodesUTF16LittleEndian() {
        var data = Data([0xFF, 0xFE])
        data.append("Привет".data(using: .utf16LittleEndian)!)
        #expect(DocumentTextDecoder.decode(data) == "Привет")
    }

    @Test("UTF-16 big endian with BOM")
    func decodesUTF16BigEndian() {
        var data = Data([0xFE, 0xFF])
        data.append("Привет".data(using: .utf16BigEndian)!)
        #expect(DocumentTextDecoder.decode(data) == "Привет")
    }

    @Test("Latin-1 fallback decodes non-UTF-8 bytes")
    func decodesLatin1Fallback() {
        // "café" in ISO Latin-1: 0xE9 is an invalid standalone UTF-8 byte.
        let data = Data([0x63, 0x61, 0x66, 0xE9])
        #expect(DocumentTextDecoder.decode(data) == "café")
    }

    @Test("Whitespace-only documents stay readable")
    func decodesWhitespaceOnly() {
        #expect(DocumentTextDecoder.decode(Data(" \n\t".utf8)) == " \n\t")
    }
}

import Foundation
import Testing
@testable import LittleD

@Suite("Reader document loader")
struct ReaderDocumentLoaderTests {
    @Test("Loads UTF-8 markdown")
    func loadsMarkdown() async throws {
        let url = try writeFile(Data("# Заголовок\n\nТекст".utf8), fileExtension: "md")
        defer { try? FileManager.default.removeItem(at: url) }

        let loaded = try await ReaderDocumentLoader.load(at: url, format: .markdown)

        #expect(loaded.format == .markdown)
        #expect(loaded.text == "# Заголовок\n\nТекст")
        #expect(!loaded.isEmpty)
    }

    @Test("Empty file is a valid empty document")
    func loadsEmptyFile() async throws {
        let url = try writeFile(Data(), fileExtension: "md")
        defer { try? FileManager.default.removeItem(at: url) }

        let loaded = try await ReaderDocumentLoader.load(at: url, format: .markdown)

        #expect(loaded.text.isEmpty)
        #expect(loaded.isEmpty)
    }

    @Test("Quarto preprocessing runs inside the loader")
    func loadsQuarto() async throws {
        let source = """
        ---
        title: "Отчёт"
        ---
        # Выводы

        ::: {.callout-note}
        Проверьте данные.
        :::
        """
        let url = try writeFile(Data(source.utf8), fileExtension: "qmd")
        defer { try? FileManager.default.removeItem(at: url) }

        let loaded = try await ReaderDocumentLoader.load(at: url, format: .quarto)

        #expect(loaded.text.contains("# Выводы"))
        #expect(loaded.text.contains("> [!NOTE]"))
        #expect(!loaded.text.contains("title:"))
        #expect(loaded.frontMatter.title == "Отчёт")
    }

    @Test("UTF-16 documents are decoded")
    func loadsUTF16() async throws {
        var data = Data([0xFF, 0xFE])
        data.append("Привет".data(using: .utf16LittleEndian)!)
        let url = try writeFile(data, fileExtension: "md")
        defer { try? FileManager.default.removeItem(at: url) }

        let loaded = try await ReaderDocumentLoader.load(at: url, format: .markdown)

        #expect(loaded.text == "Привет")
    }

    @Test("A cancelled load throws CancellationError")
    func cancelledLoadDoesNotPublish() async throws {
        let url = try writeFile(Data(String(repeating: "текст\n", count: 100).utf8), fileExtension: "md")
        defer { try? FileManager.default.removeItem(at: url) }

        let task = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            return try await ReaderDocumentLoader.load(at: url, format: .markdown)
        }

        await #expect(throws: CancellationError.self) {
            _ = try await task.value
        }
    }

    private func writeFile(_ data: Data, fileExtension: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory
            .appending(path: "littled-loader-\(UUID().uuidString).\(fileExtension)")
        try data.write(to: url)
        return url
    }
}

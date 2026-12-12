import Foundation
import Observation

/// Owns the on-disk library at `Documents/Library` and the list shown by the UI.
///
/// All mutations happen on the main actor; the file-system work is pushed to a
/// detached task so large imports and directory scans never block scrolling.
@MainActor
@Observable
final class LibraryStore {
    private(set) var documents: [DocumentFile] = []
    private(set) var isBootstrapping = false

    let libraryURL: URL

    @ObservationIgnored private let fileManager: FileManager
    @ObservationIgnored private var hasBootstrapped = false

    nonisolated init(libraryURL: URL? = nil, fileManager: FileManager = .default) {
        self.fileManager = fileManager
        self.libraryURL = libraryURL ?? Self.defaultLibraryURL(fileManager: fileManager)
    }

    // MARK: - Lifecycle

    func bootstrap() async {
        guard !hasBootstrapped else { return }
        hasBootstrapped = true
        isBootstrapping = true
        defer { isBootstrapping = false }

        let url = libraryURL
        do {
            try await Task.detached(priority: .userInitiated) {
                try Self.prepareLibrary(at: url)
                Self.seedDemoFilesIfNeeded(in: url)
            }.value
        } catch {
            // Bootstrapping failures are non fatal: the library stays empty and
            // the empty state still lets the reader import files.
            NSLog("LittleD: library bootstrap failed: \(error)")
        }
        await refresh()
    }

    func refresh() async {
        let url = libraryURL
        let loaded = await Task.detached(priority: .userInitiated) {
            Self.loadDocuments(in: url)
        }.value
        documents = loaded
    }

    // MARK: - Import

    /// Copies an external document into the library and returns its new handle.
    @discardableResult
    func importFile(at sourceURL: URL) async throws -> DocumentFile {
        let url = libraryURL
        do {
            let imported = try await Task.detached(priority: .userInitiated) {
                try Self.copyIntoLibrary(sourceURL: sourceURL, libraryURL: url)
            }.value
            await refresh()
            return imported
        } catch let error as LibraryError {
            throw error
        } catch {
            throw LibraryError.copyFailed(error.localizedDescription)
        }
    }

    // MARK: - Mutations

    func delete(_ document: DocumentFile) throws {
        do {
            try fileManager.removeItem(at: document.url)
        } catch {
            throw LibraryError.deleteFailed(error.localizedDescription)
        }
        documents.removeAll { $0.id == document.id }
    }

    /// Renames the file on disk, keeping the original extension. The new name is
    /// disambiguated instead of overwriting an existing document.
    @discardableResult
    func rename(_ document: DocumentFile, to rawName: String) throws -> DocumentFile {
        let trimmed = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw LibraryError.emptyName }

        let forbidden: Set<Character> = ["/", "\\", ":"]
        guard !trimmed.contains(where: forbidden.contains),
              trimmed != ".",
              trimmed != ".." else {
            throw LibraryError.invalidName
        }

        var base = trimmed
        let typedExtension = (trimmed as NSString).pathExtension.lowercased()
        if !typedExtension.isEmpty, DocumentFormat(fileExtension: typedExtension) != nil {
            base = (trimmed as NSString).deletingPathExtension
        }
        guard !base.isEmpty else { throw LibraryError.emptyName }

        let fileName = "\(base).\(document.format.canonicalExtension)"
        guard fileName != document.fileName else { return document }

        let destination = Self.uniqueDestination(
            fileName: fileName,
            in: libraryURL,
            excluding: document.url,
            fileManager: fileManager
        )

        do {
            try fileManager.moveItem(at: document.url, to: destination)
        } catch {
            throw LibraryError.renameFailed(error.localizedDescription)
        }

        let renamed = Self.makeDocument(at: destination, format: document.format) ?? DocumentFile(
            fileName: destination.lastPathComponent,
            format: document.format,
            modifiedAt: Date(),
            sizeBytes: document.sizeBytes,
            url: destination
        )

        if let index = documents.firstIndex(where: { $0.id == document.id }) {
            documents[index] = renamed
        }
        return renamed
    }

    // MARK: - File system (background safe)

    nonisolated static func defaultLibraryURL(fileManager: FileManager = .default) -> URL {
        let base = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? fileManager.temporaryDirectory
        return base.appending(path: "Library", directoryHint: .isDirectory)
    }

    nonisolated static func prepareLibrary(at libraryURL: URL, fileManager: FileManager = .default) throws {
        do {
            try fileManager.createDirectory(
                at: libraryURL,
                withIntermediateDirectories: true,
                attributes: nil
            )
        } catch {
            throw LibraryError.couldNotCreateLibrary(error.localizedDescription)
        }
    }

    /// Copies the three bundled demo documents the first time the app runs.
    nonisolated static func seedDemoFilesIfNeeded(in libraryURL: URL, fileManager: FileManager = .default) {
        let marker = libraryURL.appending(path: ".demo-seeded")
        guard !fileManager.fileExists(atPath: marker.path(percentEncoded: false)) else { return }

        if let demoDirectory = WebResources.url(for: "DemoFiles", isDirectory: true) {
            for name in ["demo.md", "demo.qmd", "demo.html"] {
                let source = demoDirectory.appending(path: name)
                let destination = libraryURL.appending(path: name)
                guard fileManager.fileExists(atPath: source.path(percentEncoded: false)),
                      !fileManager.fileExists(atPath: destination.path(percentEncoded: false)) else {
                    continue
                }
                try? fileManager.copyItem(at: source, to: destination)
            }
        }

        try? Data().write(to: marker)
    }

    nonisolated static func loadDocuments(in libraryURL: URL, fileManager: FileManager = .default) -> [DocumentFile] {
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .fileSizeKey, .isRegularFileKey]
        guard let urls = try? fileManager.contentsOfDirectory(
            at: libraryURL,
            includingPropertiesForKeys: Array(keys),
            options: [.skipsHiddenFiles]
        ) else {
            return []
        }

        var result: [DocumentFile] = []
        for url in urls {
            guard let format = DocumentFormat(url: url) else { continue }
            let values = try? url.resourceValues(forKeys: keys)
            guard values?.isRegularFile == true else { continue }
            result.append(
                DocumentFile(
                    fileName: url.lastPathComponent,
                    format: format,
                    modifiedAt: values?.contentModificationDate ?? .distantPast,
                    sizeBytes: Int64(values?.fileSize ?? 0),
                    url: url
                )
            )
        }

        return result.sorted { lhs, rhs in
            if lhs.modifiedAt == rhs.modifiedAt {
                return lhs.title.localizedStandardCompare(rhs.title) == .orderedAscending
            }
            return lhs.modifiedAt > rhs.modifiedAt
        }
    }

    nonisolated static func copyIntoLibrary(
        sourceURL: URL,
        libraryURL: URL,
        fileManager: FileManager = .default
    ) throws -> DocumentFile {
        guard let format = DocumentFormat(url: sourceURL) else {
            throw LibraryError.unsupportedFormat(sourceURL.pathExtension)
        }

        let didAccess = sourceURL.startAccessingSecurityScopedResource()
        defer { if didAccess { sourceURL.stopAccessingSecurityScopedResource() } }

        try prepareLibrary(at: libraryURL, fileManager: fileManager)

        // Re-importing a file that already lives in the library is a no-op.
        let sourceFolder = sourceURL.deletingLastPathComponent().standardizedFileURL
        if sourceFolder == libraryURL.standardizedFileURL {
            if let existing = makeDocument(at: sourceURL, format: format) {
                return existing
            }
        }

        let destination = uniqueDestination(
            fileName: sourceURL.lastPathComponent,
            in: libraryURL,
            fileManager: fileManager
        )

        do {
            try fileManager.copyItem(at: sourceURL, to: destination)
        } catch {
            throw LibraryError.copyFailed(error.localizedDescription)
        }

        guard let document = makeDocument(at: destination, format: format) else {
            throw LibraryError.copyFailed("Скопированный файл недоступен.")
        }
        return document
    }

    nonisolated static func makeDocument(at url: URL, format: DocumentFormat) -> DocumentFile? {
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .fileSizeKey, .isRegularFileKey]
        guard let values = try? url.resourceValues(forKeys: keys), values.isRegularFile == true else {
            return nil
        }
        return DocumentFile(
            fileName: url.lastPathComponent,
            format: format,
            modifiedAt: values.contentModificationDate ?? Date(),
            sizeBytes: Int64(values.fileSize ?? 0),
            url: url
        )
    }

    /// `«Demo».md` conflicts become `«Demo 2».md`, `«Demo 3».md`, ...
    nonisolated static func uniqueDestination(
        fileName: String,
        in directory: URL,
        excluding excludedURL: URL? = nil,
        fileManager: FileManager = .default
    ) -> URL {
        let base = (fileName as NSString).deletingPathExtension
        let ext = (fileName as NSString).pathExtension
        var index = 1
        var candidate = directory.appending(path: fileName)

        while fileManager.fileExists(atPath: candidate.path(percentEncoded: false)),
              candidate.standardizedFileURL != excludedURL?.standardizedFileURL {
            index += 1
            let number = index
            let name = ext.isEmpty ? "\(base) \(number)" : "\(base) \(number).\(ext)"
            candidate = directory.appending(path: name)
        }
        return candidate
    }
}

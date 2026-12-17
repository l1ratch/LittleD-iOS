import SwiftUI
import UniformTypeIdentifiers

struct LibraryView: View {
    @Environment(LibraryStore.self) private var library

    private var inbox: OpenURLInbox { OpenURLInbox.shared }

    @State private var searchText = ""
    @State private var isImporterPresented = false
    @State private var renameTarget: DocumentFile?
    @State private var renameText = ""
    @State private var errorMessage: String?

    private var filteredDocuments: [DocumentFile] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return library.documents }
        return library.documents.filter {
            $0.title.localizedCaseInsensitiveContains(query)
                || $0.fileName.localizedCaseInsensitiveContains(query)
        }
    }

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Библиотека")
                .navigationDestination(for: DocumentFile.self) { document in
                    ReaderView(document: document)
                }
                .searchable(text: $searchText, prompt: "Поиск по названию")
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            isImporterPresented = true
                        } label: {
                            Label("Добавить файл", systemImage: "plus")
                        }
                        .accessibilityHint("Добавляет документ в библиотеку")
                    }
                }
                .sheet(isPresented: $isImporterPresented) {
                    DocumentPickerView(
                        contentTypes: UTType.readerImportableTypes,
                        onPick: { urls in
                            isImporterPresented = false
                            handlePickedDocuments(urls)
                        },
                        onCancel: { isImporterPresented = false }
                    )
                }
                .alert("Переименовать", isPresented: renameAlertIsPresented, presenting: renameTarget) { document in
                    TextField("Название", text: $renameText)
                        .textInputAutocapitalization(.sentences)
                    Button("Отмена", role: .cancel) { renameTarget = nil }
                    Button("Готово") { commitRename(document) }
                } message: { _ in
                    Text("Расширение файла сохранится автоматически.")
                }
                .alert("Ошибка", isPresented: errorAlertIsPresented) {
                    Button("Ок", role: .cancel) {}
                } message: {
                    Text(errorMessage ?? "")
                }
                .task(id: inbox.pending) {
                    await importIncomingURLs()
                }
                .task {
                    await library.bootstrap()
                }
        }
    }

    @ViewBuilder
    private var content: some View {
        if library.isBootstrapping && library.documents.isEmpty {
            ProgressView("Загрузка библиотеки…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if library.documents.isEmpty {
            emptyLibraryState
        } else if filteredDocuments.isEmpty {
            ContentUnavailableView.search(text: searchText)
        } else {
            documentList
        }
    }

    private var emptyLibraryState: some View {
        ContentUnavailableView {
            Label("Библиотека пуста", systemImage: "books.vertical")
        } description: {
            Text("Добавьте Markdown, Quarto или HTML-документ. Чтение работает полностью офлайн.")
        } actions: {
            Button("Добавить файл") {
                isImporterPresented = true
            }
            .buttonStyle(.borderedProminent)
        }
    }

    private var documentList: some View {
        List {
            ForEach(filteredDocuments) { document in
                NavigationLink(value: document) {
                    DocumentRow(document: document)
                }
                .accessibilityIdentifier("document-row-\(document.fileName)")
                .swipeActions(edge: .leading, allowsFullSwipe: false) {
                    Button {
                        beginRename(document)
                    } label: {
                        Label("Переименовать", systemImage: "pencil")
                    }
                    .tint(.indigo)
                }
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button(role: .destructive) {
                        delete(document)
                    } label: {
                        Label("Удалить", systemImage: "trash")
                    }
                }
                .contextMenu {
                    Button {
                        beginRename(document)
                    } label: {
                        Label("Переименовать", systemImage: "pencil")
                    }
                    Button(role: .destructive) {
                        delete(document)
                    } label: {
                        Label("Удалить", systemImage: "trash")
                    }
                }
            }
        }
        .listStyle(.plain)
        .refreshable {
            await library.refresh()
        }
    }

    // MARK: - Import

    private func importIncomingURLs() async {
        let urls = inbox.drain()
        guard !urls.isEmpty else { return }
        for url in urls {
            do {
                try await library.importFile(at: url)
            } catch {
                present(error)
            }
        }
    }

    /// The picker hands out readable copies, filtered once more here so a file
    /// with an unsupported extension never reaches the library.
    private func handlePickedDocuments(_ urls: [URL]) {
        let supported = urls.filter { DocumentFormat(url: $0) != nil }
        guard !supported.isEmpty else {
            if let first = urls.first {
                present(LibraryError.unsupportedFormat(first.pathExtension))
            }
            return
        }
        Task {
            for url in supported {
                do {
                    try await library.importFile(at: url)
                } catch {
                    present(error)
                    break
                }
            }
        }
    }

    // MARK: - Rename and delete

    private var renameAlertIsPresented: Binding<Bool> {
        Binding(
            get: { renameTarget != nil },
            set: { isPresented in if !isPresented { renameTarget = nil } }
        )
    }

    private var errorAlertIsPresented: Binding<Bool> {
        Binding(
            get: { errorMessage != nil },
            set: { isPresented in if !isPresented { errorMessage = nil } }
        )
    }

    private func beginRename(_ document: DocumentFile) {
        renameText = document.title
        renameTarget = document
    }

    private func commitRename(_ target: DocumentFile) {
        let name = renameText
        renameTarget = nil
        do {
            try library.rename(target, to: name)
        } catch {
            present(error)
        }
    }

    private func delete(_ document: DocumentFile) {
        do {
            try library.delete(document)
        } catch {
            present(error)
        }
    }

    private func present(_ error: any Error) {
        errorMessage = (error as? LibraryError)?.localizedDescription ?? error.localizedDescription
    }
}

#Preview("Library") {
    LibraryView()
        .environment(LibraryStore(libraryURL: FileManager.default.temporaryDirectory.appending(path: "PreviewLibrary")))
}

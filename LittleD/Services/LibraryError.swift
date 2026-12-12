import Foundation

/// Errors surfaced by `LibraryStore`, already localized for the UI.
enum LibraryError: LocalizedError, Sendable, Equatable {
    case unsupportedFormat(String)
    case emptyName
    case invalidName
    case couldNotCreateLibrary(String)
    case copyFailed(String)
    case renameFailed(String)
    case deleteFailed(String)

    var errorDescription: String? {
        switch self {
        case .unsupportedFormat(let ext):
            ext.isEmpty
                ? "Этот файл не похож на документ. Поддерживаются .md, .markdown, .qmd, .html и .htm."
                : "Формат «.\(ext)» не поддерживается. Нужны .md, .markdown, .qmd, .html или .htm."
        case .emptyName:
            "Название не может быть пустым."
        case .invalidName:
            "Название не может содержать «/», «\\» или «:»."
        case .couldNotCreateLibrary(let reason):
            "Не удалось подготовить библиотеку: \(reason)"
        case .copyFailed(let reason):
            "Не удалось скопировать файл: \(reason)"
        case .renameFailed(let reason):
            "Не удалось переименовать файл: \(reason)"
        case .deleteFailed(let reason):
            "Не удалось удалить файл: \(reason)"
        }
    }
}

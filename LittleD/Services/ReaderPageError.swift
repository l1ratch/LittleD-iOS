import Foundation

/// User-facing failures of the reading screen.
enum ReaderPageError: LocalizedError, Equatable {
    case missingWebEngine
    case unreadableDocument
    case webEngineFailed
    case rendererUnavailable

    var errorDescription: String? {
        switch self {
        case .missingWebEngine:
            "Не удалось найти офлайн-движок в бандле приложения."
        case .unreadableDocument:
            "Файл повреждён или недоступен для чтения."
        case .webEngineFailed:
            "Офлайн-движок не загрузился. Попробуйте открыть документ ещё раз."
        case .rendererUnavailable:
            "Не удалось отрисовать документ."
        }
    }
}

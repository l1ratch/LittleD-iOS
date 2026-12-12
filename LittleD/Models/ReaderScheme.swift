import Foundation

/// Appearance override for the reading surface. `system` follows the device
/// and keeps `prefers-color-scheme` live inside the web view.
enum ReaderScheme: String, CaseIterable, Identifiable, Sendable {
    case system
    case light
    case dark

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .system: "Системная"
        case .light: "Светлая"
        case .dark: "Тёмная"
        }
    }

    static let storageKey = "reader.scheme"
}

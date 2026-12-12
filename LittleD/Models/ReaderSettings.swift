import Foundation

/// Reader typography values shared by the views, `@AppStorage` and the web
/// bridge.
enum ReaderSettings {
    static let fontScaleKey = "reader.fontScale"
    static let defaultFontScale: Double = 1
    static let minimumFontScale: Double = 0.8
    static let maximumFontScale: Double = 1.6
    static let fontScaleStep: Double = 0.1

    /// Rounds to the A-/A+ step and keeps the value inside the supported range.
    static func clampedFontScale(_ value: Double) -> Double {
        let rounded = (value * 10).rounded() / 10
        return min(maximumFontScale, max(minimumFontScale, rounded))
    }

    static func percentLabel(for scale: Double) -> String {
        "\(Int((clampedFontScale(scale) * 100).rounded()))%"
    }
}

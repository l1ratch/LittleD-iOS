import Foundation

/// Locates bundled web assets. Xcode can copy the `Resources/Web` folder either
/// as `Web/` or with the intermediate `Resources/` path depending on how the
/// folder reference is configured, so every lookup tries the known layouts.
enum WebResources {
    private static let candidateSubdirectories = ["Web", "Resources/Web", "WebResources"]

    static func url(for relativePath: String, isDirectory: Bool = false) -> URL? {
        if isDirectory {
            for subdirectory in candidateSubdirectories {
                if let url = Bundle.main.url(forResource: relativePath, withExtension: nil, subdirectory: subdirectory) {
                    return url
                }
            }
            return Bundle.main.url(forResource: relativePath, withExtension: nil)
        }

        let path = relativePath as NSString
        let resource = path.deletingPathExtension
        let ext = path.pathExtension.isEmpty ? nil : path.pathExtension

        for subdirectory in candidateSubdirectories {
            if let url = Bundle.main.url(forResource: resource, withExtension: ext, subdirectory: subdirectory) {
                return url
            }
        }
        return Bundle.main.url(forResource: resource, withExtension: ext)
    }

    /// Text contents of a bundled asset. Returns `nil` when the asset is missing
    /// so previews and unit tests can degrade gracefully.
    static func string(for relativePath: String) -> String? {
        guard let url = url(for: relativePath) else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }
}

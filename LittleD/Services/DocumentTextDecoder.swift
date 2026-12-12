import Foundation

/// Decodes document bytes written by any reasonable editor.
///
/// Order: UTF-8/UTF-16 BOM, strict UTF-8, Latin-1 fallback. Latin-1 always
/// decodes, so a binary file still produces readable replacement characters
/// instead of failing the whole reader.
enum DocumentTextDecoder {
    static func decode(_ data: Data) -> String? {
        guard !data.isEmpty else { return "" }

        if let decoded = decodeByteOrderMarked(data) {
            return decoded
        }
        if let decoded = String(data: data, encoding: .utf8) {
            return decoded
        }
        return String(data: data, encoding: .isoLatin1)
    }

    private static func decodeByteOrderMarked(_ data: Data) -> String? {
        let prefix = [UInt8](data.prefix(4))

        if prefix.starts(with: [0xEF, 0xBB, 0xBF]) {
            return String(data: Data(data.dropFirst(3)), encoding: .utf8)
        }
        if prefix.starts(with: [0xFF, 0xFE]) {
            return String(data: Data(data.dropFirst(2)), encoding: .utf16LittleEndian)
        }
        if prefix.starts(with: [0xFE, 0xFF]) {
            return String(data: Data(data.dropFirst(2)), encoding: .utf16BigEndian)
        }
        return nil
    }
}

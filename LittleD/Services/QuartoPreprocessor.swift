import Foundation

/// Normalizes Quarto and Markdown sources into the Markdown that `renderer.js`
/// expects. The web engine deliberately knows nothing about Quarto syntax:
/// front matter is lifted out for the native property card, fenced callouts
/// become GitHub alerts and executable chunks become highlighted code blocks.
///
/// The type is pure and `nonisolated` so it can run in `Task.detached` while a
/// document is being prepared for the reader.
enum QuartoPreprocessor {
    // MARK: - Types

    struct FrontMatter: Sendable, Equatable {
        /// Flat scalar fields. Nested keys are ignored beyond their first level.
        var fields: [String: String] = [:]
        /// List fields such as `tags` or `categories`.
        var lists: [String: [String]] = [:]

        var isEmpty: Bool { fields.isEmpty && lists.isEmpty }

        var title: String? { field("title") }
        var subtitle: String? { field("subtitle") }
        var summary: String? { field("description") ?? field("abstract") }
        var date: String? { field("date") }

        var author: String? {
            if let author = field("author") { return author }
            let authors = lists["author"] ?? lists["authors"]
            return authors?.isEmpty == false ? authors?.joined(separator: ", ") : nil
        }

        var tags: [String] { lists["tags"] ?? [] }
        var categories: [String] { lists["categories"] ?? [] }

        /// Properties shown in the reader header, in a stable order.
        var displayProperties: [(label: String, value: String)] {
            var properties: [(label: String, value: String)] = []
            if let subtitle, !subtitle.isEmpty { properties.append((label: "Подзаголовок", value: subtitle)) }
            if let author, !author.isEmpty { properties.append((label: "Автор", value: author)) }
            if let date, !date.isEmpty { properties.append((label: "Дата", value: date)) }
            if !categories.isEmpty {
                properties.append((label: "Категории", value: categories.joined(separator: ", ")))
            }
            if !tags.isEmpty { properties.append((label: "Теги", value: tags.joined(separator: ", "))) }
            return properties
        }

        private func field(_ key: String) -> String? {
            guard let value = fields[key] else { return nil }
            let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
    }

    struct Output: Sendable, Equatable {
        var markdown: String
        var frontMatter: FrontMatter
        var warnings: [String]
    }

    // MARK: - Entry point

    static func preprocess(_ source: String, format: DocumentFormat) -> Output {
        var warnings: [String] = []
        let normalized = normalizeLineEndings(source)

        guard format != .html else {
            return Output(markdown: normalized, frontMatter: FrontMatter(), warnings: warnings)
        }

        let (frontMatter, body) = splitFrontMatter(from: normalized, warnings: &warnings)
        let markdown = format == .quarto ? normalizeQuarto(body, warnings: &warnings) : body
        return Output(markdown: markdown, frontMatter: frontMatter, warnings: warnings)
    }

    // MARK: - Line endings

    static func normalizeLineEndings(_ source: String) -> String {
        var text = source
        if text.first == "\u{FEFF}" {
            text.removeFirst()
        }
        return text
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
    }

    // MARK: - Front matter

    private static func splitFrontMatter(
        from source: String,
        warnings: inout [String]
    ) -> (FrontMatter, String) {
        let lines = source.components(separatedBy: "\n")
        guard let firstContentLine = lines.firstIndex(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }),
              lines[firstContentLine].trimmingCharacters(in: .whitespaces) == "---" else {
            return (FrontMatter(), source)
        }

        guard let closingIndex = lines[(firstContentLine + 1)...].firstIndex(where: { line in
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            return trimmed == "---" || trimmed == "..."
        }) else {
            warnings.append("Блок frontmatter открыт, но не закрыт.")
            return (FrontMatter(), source)
        }

        let yamlLines = Array(lines[(firstContentLine + 1)..<closingIndex])
        let frontMatter = parseFrontMatter(yamlLines)
        let bodyLines = Array(lines[(closingIndex + 1)...])
        let body = bodyLines.drop(while: { $0.trimmingCharacters(in: .whitespaces).isEmpty })
        return (frontMatter, body.joined(separator: "\n"))
    }

    /// A deliberately small YAML subset: scalars, quoted scalars, inline lists,
    /// block lists, `|` / `>` block scalars and simple nested keys.
    static func parseFrontMatter(_ lines: [String]) -> FrontMatter {
        var frontMatter = FrontMatter()
        var index = 0
        var lastKey: String?

        func indentation(of line: String) -> Int {
            line.prefix { $0 == " " || $0 == "\t" }.count
        }

        while index < lines.count {
            let rawLine = lines[index]
            index += 1

            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty || trimmed.hasPrefix("#") { continue }

            if trimmed.hasPrefix("- "), let key = lastKey {
                let item = unquote(String(trimmed.dropFirst(2)).trimmingCharacters(in: .whitespaces))
                if !item.isEmpty {
                    frontMatter.lists[key, default: []].append(item)
                }
                continue
            }

            guard let colon = trimmed.firstIndex(of: ":") else { continue }
            let key = unquote(String(trimmed[..<colon]).trimmingCharacters(in: .whitespaces))
            guard !key.isEmpty else { continue }
            let value = String(trimmed[trimmed.index(after: colon)...])
                .trimmingCharacters(in: .whitespaces)

            if value.isEmpty {
                lastKey = key
                continue
            }

            if value == "|" || value == ">" || value.hasPrefix("|") || value.hasPrefix(">") {
                let folded = value.hasPrefix(">")
                let baseIndent = indentation(of: rawLine)
                var block: [String] = []
                while index < lines.count {
                    let next = lines[index]
                    if next.trimmingCharacters(in: .whitespaces).isEmpty {
                        block.append("")
                        index += 1
                        continue
                    }
                    guard indentation(of: next) > baseIndent else { break }
                    block.append(next.trimmingCharacters(in: .whitespaces))
                    index += 1
                }
                while block.last?.isEmpty == true { block.removeLast() }
                frontMatter.fields[key] = folded ? block.joined(separator: " ") : block.joined(separator: "\n")
                lastKey = key
                continue
            }

            if value.hasPrefix("["), value.hasSuffix("]") {
                let inner = value.dropFirst().dropLast()
                let items = inner
                    .split(separator: ",")
                    .map { unquote(String($0).trimmingCharacters(in: .whitespaces)) }
                    .filter { !$0.isEmpty }
                frontMatter.lists[key] = items
                frontMatter.fields[key] = items.joined(separator: ", ")
                lastKey = key
                continue
            }

            frontMatter.fields[key] = unquote(stripInlineComment(value))
            lastKey = key
        }

        return frontMatter
    }

    private static func stripInlineComment(_ value: String) -> String {
        var inSingle = false
        var inDouble = false
        var previous: Character = " "
        for (offset, character) in value.enumerated() {
            switch character {
            case "'" where !inDouble:
                inSingle.toggle()
            case "\"" where !inSingle:
                inDouble.toggle()
            case "#" where !inSingle && !inDouble && previous == " ":
                return String(value.prefix(offset)).trimmingCharacters(in: .whitespaces)
            default:
                break
            }
            previous = character
        }
        return value
    }

    private static func unquote(_ value: String) -> String {
        guard value.count >= 2 else { return value }
        let first = value.first
        let last = value.last
        guard (first == "\"" && last == "\"") || (first == "'" && last == "'") else { return value }
        var inner = String(value.dropFirst().dropLast())
        if first == "\"" {
            inner = inner
                .replacingOccurrences(of: "\\\"", with: "\"")
                .replacingOccurrences(of: "\\n", with: "\n")
        } else {
            inner = inner.replacingOccurrences(of: "''", with: "'")
        }
        return inner
    }

    // MARK: - Quarto normalization

    private struct DivFrame {
        let isCallout: Bool
    }

    private struct Callout {
        let type: String
        let title: String?
    }

    private struct ChunkFence {
        let character: Character
        let count: Int
        let language: String?
    }

    static func normalizeQuarto(_ source: String, warnings: inout [String]) -> String {
        let lines = source.components(separatedBy: "\n")
        var output: [String] = []
        var quoteDepth = 0
        var divStack: [DivFrame] = []
        var fence: ChunkFence?
        var fenceIsChunk = false

        func emit(_ text: String) {
            guard quoteDepth > 0 else {
                output.append(text)
                return
            }
            let prefix = String(repeating: "> ", count: quoteDepth)
            if text.isEmpty {
                output.append(prefix.trimmingCharacters(in: .whitespaces))
            } else {
                output.append(prefix + text)
            }
        }

        for rawLine in lines {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)

            if let openFence = fence {
                if isFenceClose(trimmed, character: openFence.character, minimumCount: openFence.count) {
                    emit(trimmed)
                    fence = nil
                    fenceIsChunk = false
                } else if fenceIsChunk && trimmed.hasPrefix("#|") {
                    // Executable chunk option, e.g. `#| echo: false`.
                    continue
                } else {
                    emit(rawLine)
                }
                continue
            }

            if let start = fenceStart(trimmed) {
                if let chunk = chunkFence(from: start) {
                    let marker = String(repeating: String(chunk.character), count: chunk.count)
                    emit(chunk.language.map { marker + $0 } ?? marker)
                    fence = chunk
                    fenceIsChunk = true
                } else {
                    emit(trimmed)
                    fence = ChunkFence(character: start.character, count: start.count, language: nil)
                    fenceIsChunk = false
                }
                continue
            }

            if trimmed.hasPrefix(":::") {
                let rest = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
                if rest.isEmpty {
                    guard let frame = divStack.popLast() else {
                        warnings.append("Лишний закрывающий ::: без открывающего блока.")
                        continue
                    }
                    if frame.isCallout {
                        quoteDepth = max(0, quoteDepth - 1)
                        // Keep callouts separated from the following block so
                        // Markdown does not fold their text into one paragraph.
                        emit("")
                    }
                    continue
                }

                if let callout = parseCallout(rest) {
                    divStack.append(DivFrame(isCallout: true))
                    quoteDepth += 1
                    let marker = "[!\(callout.type)]"
                    emit(callout.title.map { "\(marker) \($0)" } ?? marker)
                } else {
                    // Unknown fenced div: keep the content, drop the fence.
                    divStack.append(DivFrame(isCallout: false))
                }
                continue
            }

            emit(rawLine)
        }

        if fence != nil {
            warnings.append("Блок кода не закрыт до конца документа.")
        }
        if divStack.contains(where: { $0.isCallout }) {
            warnings.append("Незакрытый callout в конце документа.")
        }

        while let last = output.last,
              last.trimmingCharacters(in: .whitespaces).isEmpty
                || last.range(of: #"^[>\s]*$"#, options: .regularExpression) != nil {
            output.removeLast()
        }
        return output.joined(separator: "\n")
    }

    private static func fenceStart(_ trimmed: String) -> (character: Character, count: Int, info: String)? {
        guard let character = trimmed.first, character == "`" || character == "~" else { return nil }
        let count = trimmed.prefix { $0 == character }.count
        guard count >= 3 else { return nil }
        let info = String(trimmed.dropFirst(count)).trimmingCharacters(in: .whitespaces)
        // A closing fence has no info string and is handled inside an open fence.
        return (character, count, info)
    }

    private static func isFenceClose(_ trimmed: String, character: Character, minimumCount: Int) -> Bool {
        guard !trimmed.isEmpty else { return false }
        guard trimmed.allSatisfy({ $0 == character }) else { return false }
        return trimmed.count >= minimumCount
    }

    private static func chunkFence(
        from start: (character: Character, count: Int, info: String)
    ) -> ChunkFence? {
        let info = start.info
        guard info.hasPrefix("{"), info.hasSuffix("}") else { return nil }
        let inner = info.dropFirst().dropLast()
        let firstToken = inner
            .split(whereSeparator: { $0 == "," || $0 == " " || $0 == "\t" })
            .first
            .map(String.init) ?? ""
        let language = firstToken.hasPrefix(".") ? String(firstToken.dropFirst()) : firstToken
        guard !language.isEmpty, !language.hasPrefix("=") else {
            return ChunkFence(character: start.character, count: start.count, language: nil)
        }
        return ChunkFence(character: start.character, count: start.count, language: language)
    }

    private static func parseCallout(_ rest: String) -> Callout? {
        guard let range = rest.range(of: "callout-") else { return nil }
        let remainder = rest[range.upperBound...]
        let type = String(remainder.prefix { $0.isLetter || $0 == "-" }).lowercased()
        let supported = ["note", "tip", "important", "warning", "caution"]
        let resolved = supported.contains(type) ? type : "note"
        let title = calloutTitle(in: rest)
        return Callout(type: resolved.uppercased(), title: title)
    }

    private static func calloutTitle(in rest: String) -> String? {
        for quote in ["\"", "'"] {
            let pattern = "title=" + quote
            guard let start = rest.range(of: pattern) else { continue }
            let remainder = rest[start.upperBound...]
            guard let end = remainder.firstIndex(of: Character(quote)) else { continue }
            let title = String(remainder[..<end]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !title.isEmpty {
                return title.replacingOccurrences(of: "\n", with: " ")
            }
        }
        return nil
    }
}

import SwiftUI

struct DocumentRow: View {
    let document: DocumentFile

    var body: some View {
        HStack(spacing: 14) {
            formatIcon
            VStack(alignment: .leading, spacing: 4) {
                Text(document.title)
                    .font(.headline)
                    .foregroundStyle(.primary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)

                HStack(spacing: 8) {
                    formatBadge
                    Text(document.formattedModifiedDate)
                    Text("·")
                    Text(document.formattedSize)
                }
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 6)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(document.accessibilityDescription)
    }

    private var formatIcon: some View {
        RoundedRectangle(cornerRadius: 11, style: .continuous)
            .fill(document.format.tint.opacity(0.14))
            .frame(width: 44, height: 44)
            .overlay {
                Image(systemName: document.format.symbolName)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(document.format.tint)
            }
            .overlay {
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .strokeBorder(document.format.tint.opacity(0.18), lineWidth: 0.5)
            }
            .accessibilityHidden(true)
    }

    private var formatBadge: some View {
        Text(document.format.badge)
            .font(.system(size: 9, weight: .bold, design: .rounded))
            .tracking(0.5)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(document.format.tint.opacity(0.14), in: .rect(cornerRadius: 4, style: .continuous))
            .foregroundStyle(document.format.tint)
            .accessibilityLabel(document.format.displayName)
    }
}

extension DocumentFormat {
    var tint: Color {
        switch self {
        case .markdown: .blue
        case .quarto: .indigo
        case .html: .orange
        }
    }
}

#Preview("Document rows") {
    List {
        DocumentRow(document: .preview(fileName: "Заметки о Swift.md", format: .markdown))
        DocumentRow(document: .preview(fileName: "Анализ.qmd", format: .quarto))
        DocumentRow(document: .preview(fileName: "Отчёт.html", format: .html))
    }
    .listStyle(.plain)
}

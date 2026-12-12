import SwiftUI

/// The heading list (h1-h4). On appear it scrolls to the heading that is
/// currently at the top of the document.
struct TableOfContentsSheet: View {
    let headings: [HeadingItem]
    let activeHeadingID: String?
    let onSelect: (HeadingItem) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Содержание")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Готово") { dismiss() }
                            .accessibilityIdentifier("toc-done")
                    }
                }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder
    private var content: some View {
        if headings.isEmpty {
            ContentUnavailableView {
                Label("Нет заголовков", systemImage: "list.bullet.indent")
            } description: {
                Text("В документе нет заголовков h1–h4.")
            }
        } else {
            ScrollViewReader { proxy in
                List(headings) { heading in
                    Button {
                        onSelect(heading)
                        dismiss()
                    } label: {
                        row(for: heading)
                    }
                    .buttonStyle(.plain)
                    .id(heading.id)
                    .accessibilityIdentifier("toc-row-\(heading.id)")
                }
                .listStyle(.plain)
                .accessibilityIdentifier("toc-list")
                .onAppear {
                    guard let activeHeadingID else { return }
                    proxy.scrollTo(activeHeadingID, anchor: .center)
                }
                .onChange(of: activeHeadingID) { _, newValue in
                    guard let newValue else { return }
                    withAnimation(.easeInOut(duration: 0.2)) {
                        proxy.scrollTo(newValue, anchor: .center)
                    }
                }
            }
        }
    }

    private func row(for heading: HeadingItem) -> some View {
        HStack(spacing: 8) {
            Text(heading.text)
                .font(font(for: heading))
                .foregroundStyle(heading.id == activeHeadingID ? Color.accentColor : Color.primary)
                .lineLimit(2)
                .multilineTextAlignment(.leading)

            Spacer(minLength: 0)

            if heading.id == activeHeadingID {
                Image(systemName: "circle.fill")
                    .font(.system(size: 7, weight: .semibold))
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
            }
        }
        .padding(.leading, CGFloat(heading.indentLevel) * 14)
        .padding(.vertical, 3)
        .contentShape(Rectangle())
    }

    private func font(for heading: HeadingItem) -> Font {
        switch heading.level {
        case 1: .headline
        case 2: .subheadline.weight(.medium)
        default: .subheadline
        }
    }
}

#Preview("TOC") {
    TableOfContentsSheet(
        headings: [
            HeadingItem(id: "intro", text: "Введение", level: 1),
            HeadingItem(id: "setup", text: "Установка и настройка", level: 2),
            HeadingItem(id: "details", text: "Подробности", level: 3),
            HeadingItem(id: "next", text: "Что дальше", level: 1)
        ],
        activeHeadingID: "setup"
    ) { _ in }
}

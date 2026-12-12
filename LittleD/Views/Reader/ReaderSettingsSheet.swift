import SwiftUI

/// Theme, colour scheme and reader font size. The bindings point at the same
/// `@AppStorage` keys the reader observes, so changes apply to the web view
/// immediately without reloading the page.
struct ReaderSettingsSheet: View {
    let document: DocumentFile

    @Binding var themeRaw: String
    @Binding var schemeRaw: String
    @Binding var fontScale: Double

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Формат", value: document.format.displayName)
                    LabeledContent("Размер", value: document.formattedSize)
                    LabeledContent("Изменён", value: document.formattedModifiedDate)
                } header: {
                    Text("Документ")
                }

                Section {
                    Picker("Тема", selection: $themeRaw) {
                        ForEach(ReaderTheme.allCases) { theme in
                            Text(theme.displayName).tag(theme.rawValue)
                        }
                    }
                    .pickerStyle(.segmented)
                    .accessibilityIdentifier("settings-theme")
                } header: {
                    Text("Тема")
                } footer: {
                    Text("Notion — мягкие нейтральные тона, GitHub — строгие рамки и плотная типографика.")
                }

                Section {
                    Picker("Схема", selection: $schemeRaw) {
                        ForEach(ReaderScheme.allCases) { scheme in
                            Text(scheme.displayName).tag(scheme.rawValue)
                        }
                    }
                    .pickerStyle(.segmented)
                    .accessibilityIdentifier("settings-scheme")
                } header: {
                    Text("Цветовая схема")
                }

                Section {
                    HStack(spacing: 14) {
                        Image(systemName: "textformat.size.smaller")
                            .foregroundStyle(.secondary)
                        Slider(
                            value: $fontScale,
                            in: ReaderSettings.minimumFontScale...ReaderSettings.maximumFontScale,
                            step: ReaderSettings.fontScaleStep
                        )
                        .accessibilityIdentifier("settings-font-scale")
                        Image(systemName: "textformat.size.larger")
                            .foregroundStyle(.secondary)
                        Text(ReaderSettings.percentLabel(for: fontScale))
                            .font(.footnote.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .frame(width: 44, alignment: .trailing)
                    }
                } header: {
                    Text("Размер текста")
                } footer: {
                    Text("Масштаб действует для Markdown и Quarto. HTML-документы сохраняют собственный типографический масштаб.")
                }
            }
            .navigationTitle("Оформление")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Готово") { dismiss() }
                        .accessibilityIdentifier("settings-done")
                }
            }
        }
    }
}

#Preview("Settings") {
    ReaderSettingsSheet(
        document: .preview(fileName: "demo.md", format: .markdown),
        themeRaw: .constant(ReaderTheme.notion.rawValue),
        schemeRaw: .constant(ReaderScheme.system.rawValue),
        fontScale: .constant(1)
    )
}

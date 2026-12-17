import SwiftUI
import WebKit

/// The reading screen: the document in a WebKit page, plus floating Liquid
/// Glass controls and the table of contents. The document surface itself stays
/// free of app chrome.
@MainActor
struct ReaderView: View {
    let document: DocumentFile

    @Environment(\.openURL) private var openURL

    @AppStorage(ReaderTheme.storageKey) private var themeRaw = ReaderTheme.notion.rawValue
    @AppStorage(ReaderScheme.storageKey) private var schemeRaw = ReaderScheme.system.rawValue
    @AppStorage(ReaderSettings.fontScaleKey) private var fontScale = ReaderSettings.defaultFontScale

    @State private var model: ReaderPageModel
    @State private var isTableOfContentsPresented = false
    @State private var isSettingsPresented = false

    init(document: DocumentFile) {
        self.document = document
        _model = State(initialValue: ReaderPageModel(document: document))
    }

    private var theme: ReaderTheme {
        ReaderTheme(rawValue: themeRaw) ?? .notion
    }

    private var scheme: ReaderScheme {
        ReaderScheme(rawValue: schemeRaw) ?? .system
    }

    var body: some View {
        WebView(model.page)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color(uiColor: .systemBackground))
            .webViewBackForwardNavigationGestures(.disabled)
            .webViewMagnificationGestures(.disabled)
            // A WebView scrolls like a ScrollView: with `.basedOnSize` the
            // horizontal axis stops bouncing when the document fits, so a
            // vertical swipe can no longer nudge the page sideways.
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            .overlay { statusOverlay }
            .overlay(alignment: .bottom) { floatingControls }
            .navigationTitle(document.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    ShareLink(item: document.url) {
                        Label("Поделиться", systemImage: "square.and.arrow.up")
                    }
                    .accessibilityIdentifier("reader-share")
                }
            }
            .task(id: document.id) {
                let pageModel = model
                let openExternal = openURL
                let initialTheme = theme
                let initialScheme = scheme
                let initialScale = fontScale

                pageModel.setExternalURLOpener { url in
                    _ = openExternal(url)
                }
                await pageModel.loadIfNeeded(
                    theme: initialTheme,
                    scheme: initialScheme,
                    fontScale: initialScale
                )
            }
            .onChange(of: themeRaw) { _, newValue in
                let pageModel = model
                let newTheme = ReaderTheme(rawValue: newValue) ?? .notion
                Task { await pageModel.applyTheme(newTheme) }
            }
            .onChange(of: schemeRaw) { _, newValue in
                let pageModel = model
                let newScheme = ReaderScheme(rawValue: newValue) ?? .system
                Task { await pageModel.applyScheme(newScheme) }
            }
            .onChange(of: fontScale) { _, newValue in
                let pageModel = model
                Task { await pageModel.applyFontScale(newValue) }
            }
            .sheet(isPresented: $isTableOfContentsPresented) {
                let pageModel = model
                TableOfContentsSheet(
                    headings: pageModel.headings,
                    activeHeadingID: pageModel.activeHeadingID
                ) { heading in
                    Task { await pageModel.scroll(to: heading) }
                }
                .task { await pageModel.refreshActiveHeading() }
            }
            .sheet(isPresented: $isSettingsPresented) {
                ReaderSettingsSheet(
                    document: document,
                    themeRaw: $themeRaw,
                    schemeRaw: $schemeRaw,
                    fontScale: $fontScale
                )
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
            }
    }

    // MARK: - Status

    @ViewBuilder
    private var statusOverlay: some View {
        if let errorMessage = model.errorMessage {
            ContentUnavailableView {
                Label("Не удалось открыть документ", systemImage: "doc.questionmark")
            } description: {
                Text(errorMessage)
            }
            .background(Color(uiColor: .systemBackground))
        } else if model.isLoading {
            ProgressView()
                .controlSize(.large)
        }
    }

    // MARK: - Floating controls

    @ViewBuilder
    private var floatingControls: some View {
        if model.errorMessage == nil {
            GlassEffectContainer(spacing: 10) {
                HStack(spacing: 10) {
                    glassButton(
                        systemImage: "textformat.size.smaller",
                        label: "Уменьшить шрифт",
                        identifier: "reader-font-decrease",
                        isEnabled: model.isReady && fontScale > ReaderSettings.minimumFontScale + 0.001
                    ) {
                        changeFontScale(by: -ReaderSettings.fontScaleStep)
                    }

                    glassButton(
                        systemImage: "textformat.size.larger",
                        label: "Увеличить шрифт",
                        identifier: "reader-font-increase",
                        isEnabled: model.isReady && fontScale < ReaderSettings.maximumFontScale - 0.001
                    ) {
                        changeFontScale(by: ReaderSettings.fontScaleStep)
                    }

                    glassButton(
                        systemImage: "list.bullet",
                        label: "Содержание",
                        identifier: "reader-toc",
                        isEnabled: model.isReady
                    ) {
                        isTableOfContentsPresented = true
                    }

                    glassButton(
                        systemImage: "textformat",
                        label: "Оформление",
                        identifier: "reader-settings",
                        isEnabled: true
                    ) {
                        isSettingsPresented = true
                    }
                }
                .padding(6)
            }
            .padding(.bottom, 12)
            .opacity(model.isReady ? 1 : 0.45)
            .animation(.easeInOut(duration: 0.2), value: model.isReady)
        }
    }

    private func glassButton(
        systemImage: String,
        label: String,
        identifier: String,
        isEnabled: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(.primary)
                .frame(width: 44, height: 44)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: Circle())
        .disabled(!isEnabled)
        .accessibilityLabel(label)
        .accessibilityIdentifier(identifier)
    }

    private func changeFontScale(by delta: Double) {
        fontScale = ReaderSettings.clampedFontScale(fontScale + delta)
    }
}

#Preview("Reader") {
    NavigationStack {
        ReaderView(document: .preview(fileName: "demo.md", format: .markdown))
    }
}

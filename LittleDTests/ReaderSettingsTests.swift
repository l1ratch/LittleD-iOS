import Testing
@testable import LittleD

@Suite("Reader settings")
struct ReaderSettingsTests {
    @Test("Font scale clamps to the supported range")
    func clampsFontScale() {
        #expect(ReaderSettings.clampedFontScale(0.2) == ReaderSettings.minimumFontScale)
        #expect(ReaderSettings.clampedFontScale(3) == ReaderSettings.maximumFontScale)
        #expect(ReaderSettings.clampedFontScale(0.84) == 0.8)
        #expect(ReaderSettings.clampedFontScale(1.04) == 1)
        #expect(ReaderSettings.clampedFontScale(1.06) == 1.1)
    }

    @Test("Percent labels follow the clamped scale")
    func formatsPercent() {
        #expect(ReaderSettings.percentLabel(for: 1) == "100%")
        #expect(ReaderSettings.percentLabel(for: 1.24) == "120%")
        #expect(ReaderSettings.percentLabel(for: 0.5) == "80%")
        #expect(ReaderSettings.percentLabel(for: 2) == "160%")
    }

    @Test("Scheme metadata is stable")
    func schemeMetadata() {
        #expect(ReaderScheme.allCases.map(\.rawValue) == ["system", "light", "dark"])
        #expect(ReaderScheme.system.displayName == "Системная")
        #expect(ReaderScheme.light.displayName == "Светлая")
        #expect(ReaderScheme.dark.displayName == "Тёмная")
        #expect(ReaderScheme.storageKey == "reader.scheme")
    }
}

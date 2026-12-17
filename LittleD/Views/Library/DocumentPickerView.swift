import SwiftUI
import UniformTypeIdentifiers
import UIKit

/// Hosts `UIDocumentPickerViewController` inside SwiftUI.
///
/// SwiftUI's `.fileImporter` is wired through its own presentation machinery,
/// and on iOS 26 that left the picker's «Открыть» button inert: the sheet stayed
/// up and no selection ever reached the app. Keeping the UIKit picker and its
/// delegate avoids that path, so a tap on «Открыть» always delivers `onPick`.
///
/// The picker is created with `asCopy: true`, so the system hands over a
/// readable copy in a temporary directory. `LibraryStore` copies that file into
/// `Documents/Library`; no security-scoped bookmark is needed.
struct DocumentPickerView: UIViewControllerRepresentable {
    let contentTypes: [UTType]
    var allowsMultipleSelection = true
    let onPick: ([URL]) -> Void
    let onCancel: () -> Void

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let picker = UIDocumentPickerViewController(
            forOpeningContentTypes: contentTypes,
            asCopy: true
        )
        picker.delegate = context.coordinator
        picker.allowsMultipleSelection = allowsMultipleSelection
        picker.shouldShowFileExtensions = true
        return picker
    }

    func updateUIViewController(_ picker: UIDocumentPickerViewController, context: Context) {
        context.coordinator.onPick = onPick
        context.coordinator.onCancel = onCancel
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onPick: onPick, onCancel: onCancel)
    }

    @MainActor
    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        var onPick: ([URL]) -> Void
        var onCancel: () -> Void

        init(onPick: @escaping ([URL]) -> Void, onCancel: @escaping () -> Void) {
            self.onPick = onPick
            self.onCancel = onCancel
        }

        func documentPicker(
            _ controller: UIDocumentPickerViewController,
            didPickDocumentsAt urls: [URL]
        ) {
            guard !urls.isEmpty else {
                onCancel()
                return
            }
            onPick(urls)
        }

        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
            onCancel()
        }
    }
}

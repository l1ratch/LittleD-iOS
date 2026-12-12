import UIKit
import WebKit

/// Keeps the reader shell loaded: bundle files and same-document anchors are
/// allowed, web links are handed to the app's open-URL action (`openURL`), and
/// everything else is cancelled. External navigation never replaces the
/// offline template.
@MainActor
final class ReaderNavigationDecider: WebPage.NavigationDeciding {
    /// Supplied by the view so links open through SwiftUI's `openURL` action.
    var openExternalURL: (@MainActor (URL) -> Void)?

    func decidePolicy(
        for action: WebPage.NavigationAction,
        preferences: inout WebPage.NavigationPreferences
    ) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .allow }

        if url.isFileURL { return .allow }

        switch url.scheme?.lowercased() {
        case "about":
            // srcdoc documents used for HTML files live in the about scheme.
            return .allow
        case "http", "https", "mailto", "tel":
            if let openExternalURL {
                openExternalURL(url)
            } else {
                _ = await UIApplication.shared.open(url)
            }
            return .cancel
        default:
            return .cancel
        }
    }
}

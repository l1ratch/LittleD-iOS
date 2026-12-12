import UIKit

/// Receives documents opened from other apps. On a cold launch this fires before
/// the SwiftUI scene is ready, which is why URLs go through `OpenURLInbox`
/// instead of being imported straight from the delegate.
@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        open url: URL,
        options: [UIApplication.OpenURLOptionsKey: Any] = [:]
    ) -> Bool {
        OpenURLInbox.shared.enqueue(url)
        return true
    }
}

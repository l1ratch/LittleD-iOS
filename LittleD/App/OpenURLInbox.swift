import Foundation
import Observation

/// Single entry point for files opened from Files, AirDrop, Telegram and other
/// apps. SwiftUI's `.onOpenURL` and the UIKit delegate both feed this inbox; the
/// library drains it once, so a URL arriving through both paths is imported once.
@MainActor
@Observable
final class OpenURLInbox {
    static let shared = OpenURLInbox()

    private(set) var pending: [URL] = []

    @ObservationIgnored private var recentEnqueues: [URL: Date] = [:]

    private init() {}

    func enqueue(_ url: URL) {
        let now = Date()
        if let last = recentEnqueues[url], now.timeIntervalSince(last) < 3 { return }
        guard !pending.contains(url) else { return }

        recentEnqueues = recentEnqueues.filter { now.timeIntervalSince($0.value) < 10 }
        recentEnqueues[url] = now
        pending.append(url)
    }

    func drain() -> [URL] {
        let urls = pending
        pending.removeAll()
        return urls
    }
}

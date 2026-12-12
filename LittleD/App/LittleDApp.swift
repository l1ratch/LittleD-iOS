import SwiftUI

@main
@MainActor
struct LittleDApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var library = LibraryStore()

    var body: some Scene {
        WindowGroup {
            LibraryView()
                .environment(library)
                .onOpenURL { url in
                    OpenURLInbox.shared.enqueue(url)
                }
        }
    }
}

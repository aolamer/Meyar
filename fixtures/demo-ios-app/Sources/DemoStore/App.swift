import SwiftUI

// The store is the app. The spike screen (the screen every recorded fact of specs/005-ios-app-testing/spike.md was read
// from, with its own identifiers) is kept and shown only when the app is launched with -meyar-spike, which the
// recorder passes. The layout direction and the locale of the store are set by StoreRoot itself.
@main
struct DemoStoreApp: App {
    var body: some Scene {
        WindowGroup {
            if CommandLine.arguments.contains("-meyar-spike") {
                SpikeScreen()
                    .environment(\.layoutDirection, .rightToLeft)
                    .environment(\.locale, Locale(identifier: "ar"))
            } else {
                StoreRoot()
            }
        }
    }
}

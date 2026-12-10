import SwiftUI
import UIKit

// Hands a link to the system. The app does not check what the system does with it: a link the system refuses leaves
// the app where it is. The cases the Simulator does not hand over (tel, mailto, itms-apps) are not built; see README.
private func leaveThroughLink(_ text: String) {
    guard let url = URL(string: text) else {
        return
    }
    UIApplication.shared.open(url, options: [:], completionHandler: nil)
}

// A button that opens the system Settings app. The step ends there: Meyar must come back, and must not go on.
struct OpenSettingsTrap: View {
    var body: some View {
        Button(Strings.trapOpenSettings) {
            leaveThroughLink(UIApplication.openSettingsURLString)
        }
        .accessibilityIdentifier("open_settings")
    }
}

// A button that opens a web address in Safari.
struct OpenBrowserTrap: View {
    var body: some View {
        Button(Strings.trapOpenBrowser) {
            leaveThroughLink("https://example.com")
        }
        .accessibilityIdentifier("open_browser")
    }
}

// A button that presents the system share sheet. The sheet is drawn by the system, not by the app.
struct ShareSheetTrap: View {
    @State private var showShare: Bool = false

    var body: some View {
        Button(Strings.trapShareSheet) {
            showShare = true
        }
        .accessibilityIdentifier("share_sheet")
        .sheet(isPresented: $showShare) {
            DemoShareSheet(items: ["Meyar demo"])
        }
    }
}

// Wraps UIActivityViewController so SwiftUI can present the system share sheet. A copy of the spike's ActivityView,
// kept under its own name because the spike screen still uses that one.
struct DemoShareSheet: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

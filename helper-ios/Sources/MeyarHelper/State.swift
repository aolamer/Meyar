import UIKit
import XCTest

/// What the helper says about the app and the screen. It only reads: it never presses and never reads text.
struct ScreenState {
    /// The screen as last read while the app was in front; 0 x 0 x 1 until then.
    static var width = 0.0
    static var height = 0.0
    static var scale = 1.0

    let app: String
    /// "none", "alert" or "sheet" when the app is in front; "unknown" otherwise.
    let modal: String
    let keyboardUp: Bool

    var json: [String: Any] {
        let screen: [String: Any] = ["width": ScreenState.width, "height": ScreenState.height, "scale": ScreenState.scale]
        return ["app": app, "modal": modal, "keyboardUp": keyboardUp, "screen": screen]
    }

    /// Reads the app named at start: its state, and only when it is in front one snapshot of its tree. Main thread only.
    static func read(app bundleId: String) -> ScreenState {
        let name = appState(bundleId)
        guard name == "foreground" else { return ScreenState(app: name, modal: "unknown", keyboardUp: false) }
        guard let root = Snapshot.root(app: bundleId) else {
            return ScreenState(app: "unknown", modal: "unknown", keyboardUp: false)
        }
        // The application's frame is the screen in points; UIScreen reports the wrong size in the runner.
        ScreenState.width = Double(root.frame.width)
        ScreenState.height = Double(root.frame.height)
        ScreenState.scale = Double(UIScreen.main.scale)
        return ScreenState(app: name, modal: modalState(in: root), keyboardUp: keyboardFrame(in: root) != nil)
    }

    /// The process state as a word. `app.state` is safe to read even when the app is gone.
    static func appState(_ bundleId: String) -> String {
        switch XCUIApplication(bundleIdentifier: bundleId).state {
        case .runningForeground: return "foreground"
        case .runningBackground, .runningBackgroundSuspended: return "background"
        case .notRunning: return "notRunning"
        default: return "unknown"
        }
    }

    /// "none", "alert" or "sheet", from the app's tree and SpringBoard's counts. Only the numbers are read.
    static func modalState(in root: XCUIElementSnapshot) -> String {
        var alerts = 0
        var sheets = 0
        Snapshot.forEach(root) { node, _ in
            if node.elementType == .alert { alerts += 1 }
            if node.elementType == .sheet { sheets += 1 }
        }
        // SpringBoard owns the system alerts and sheets. It is asked only once the app is known to be in front.
        let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        alerts += board.alerts.count
        sheets += board.sheets.count
        return alerts > 0 ? "alert" : (sheets > 0 ? "sheet" : "none")
    }

    /// The keyboard's frame in the tree, or nil when no keyboard shows.
    static func keyboardFrame(in root: XCUIElementSnapshot) -> CGRect? {
        var found: CGRect?
        Snapshot.forEach(root) { node, _ in
            if found == nil && node.elementType == .keyboard { found = node.frame }
        }
        return found
    }
}

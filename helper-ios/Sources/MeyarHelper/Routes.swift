import Foundation
import XCTest

/// The helper's eleven routes. A route that needs the app runs on the main thread under a deadline (`MainThread`).
/// A press reads the app once, refuses or presses from that one tree, and sends no key but digits, `+` and delete.
enum Routes {
    static let version = "0.1.5"
    /// Never opened, whatever `MEYAR_SCHEMES` says: the web, the stores, the dialler, Settings, the system's own apps.
    /// The list of `packages/checks/src/ios/scheme.ts`; a test compares the two.
    static let refusedSchemes: Set<String> = Set("http https tel sms mailto facetime itms-apps itms-services maps prefs app-settings shortcuts file javascript data x-safari-http x-safari-https itms itms-appss itms-books itms-bookss itms-messages itms-messagess itms-watch itms-watchs itunes shoebox telprompt facetime-audio message app-prefs calshow music musics videos podcast podcasts".split(separator: " ").map(String.init))
    /// The element a press names: its type, identifier and label.
    typealias Named = (kind: String, identifier: String, label: String)

    static func handle(_ request: HTTPRequest, app: String) -> HTTPResponse {
        let body = jsonBody(request)
        switch (request.method, request.path) {
        case ("GET", "/health"):
            return HTTPResponse(status: 200, json: ["ok": true, "version": version, "app": app])
        case ("GET", "/state"):
            return MainThread.run(seconds: 3) { HTTPResponse(status: 200, json: ScreenState.read(app: app).json) }
        case ("GET", "/snapshot"):
            return MainThread.run(seconds: 18) { snapshot(app: app) }
        case ("POST", "/tap"):
            guard let x = body["x"] as? Double, let y = body["y"] as? Double, let expect = expectation(body) else {
                return HTTPResponse(status: 400)
            }
            return MainThread.run(seconds: 8) { tap(app: app, x: x, y: y, expect: expect) }
        case ("POST", "/type"):
            guard let text = body["text"] as? String else { return HTTPResponse(status: 400) }
            guard (1...20).contains(text.count), text.allSatisfy({ "0123456789+".contains($0) }) else {
                return refused("bad_body")
            }
            return MainThread.run(seconds: keysDeadline(text.count)) { typeText(app: app, text) }
        case ("POST", "/clear"):
            guard let length = body["length"] as? Int else { return HTTPResponse(status: 400) }
            guard (0...200).contains(length) else { return refused("bad_body") }
            let keys = String(repeating: XCUIKeyboardKey.delete.rawValue, count: length + 2)
            return MainThread.run(seconds: keysDeadline(length + 2)) { typeText(app: app, keys) }
        case ("POST", "/swipe"):
            guard let x1 = body["x1"] as? Double, let y1 = body["y1"] as? Double, let x2 = body["x2"] as? Double,
                  let y2 = body["y2"] as? Double, let ms = body["ms"] as? Int else { return HTTPResponse(status: 400) }
            guard (100...1000).contains(ms) else { return refused("bad_body") }
            let start = CGPoint(x: CGFloat(x1), y: CGFloat(y1))
            let end = CGPoint(x: CGFloat(x2), y: CGFloat(y2))
            return MainThread.run(seconds: 5 + Double(ms) / 1000) { swipe(app: app, start: start, end: end, ms: ms) }
        case ("POST", "/leave-field"):
            guard let x = body["x"] as? Double, let y = body["y"] as? Double, let expect = expectation(body) else {
                return HTTPResponse(status: 400)
            }
            return MainThread.run(seconds: 8) { leaveField(app: app, x: x, y: y, expect: expect) }
        case ("POST", "/activate"):
            return MainThread.run(seconds: 8) { activate(app: app) }
        case ("POST", "/open"):
            guard let link = body["url"] as? String else { return HTTPResponse(status: 400) }
            return MainThread.run(seconds: 25) { open(app: app, link: link) }
        case ("POST", "/shutdown"):
            return HTTPResponse(status: 200, json: ["ok": true], stops: true)
        default:
            return HTTPResponse(status: 404)
        }
    }

    /// The deadline of a call that sends `count` keys: 15 s and 3 s a key, 175 s at most. The Mac waits 5 s longer.
    private static func keysDeadline(_ count: Int) -> Double { min(175, 15 + 3 * Double(count)) }

    /// The app's tree when a press may go ahead, or the reason it may not. Nothing is pressed here.
    private static func ready(_ app: String) -> (root: XCUIElementSnapshot?, refusal: String?) {
        guard ScreenState.appState(app) == "foreground", let root = Snapshot.root(app: app) else {
            return (nil, "not_foreground")
        }
        if ScreenState.modalState(in: root) != "none" { return (nil, "modal") }
        return (root, nil)
    }

    private static func snapshot(app: String) -> HTTPResponse {
        let state = ScreenState.read(app: app)
        guard state.app == "foreground", state.modal == "none", let root = Snapshot.root(app: app) else {
            var json = state.json
            json["ok"] = false
            return HTTPResponse(status: 409, json: json)
        }
        return HTTPResponse(status: 200, json: Snapshot.build(root))
    }

    private static func tap(app: String, x: Double, y: Double, expect: Named) -> HTTPResponse {
        let step = ready(app)
        guard let root = step.root else { return refused(step.refusal ?? "not_foreground") }
        let point = CGPoint(x: CGFloat(x), y: CGFloat(y))
        guard CGRect(origin: .zero, size: root.frame.size).contains(point) else { return refused("outside") }
        let absolute = CGPoint(x: root.frame.minX + point.x, y: root.frame.minY + point.y)
        guard let hit = Snapshot.deepest(root, at: absolute), hit.enabled else { return refused("not_hittable") }
        guard hit.kind == expect.kind, hit.identifier == expect.identifier, hit.label == expect.label else {
            return refused("element_changed")
        }
        press(app, point)
        return ok()
    }

    /// Types into the focused element of the tree read in this step; refused when nothing has focus.
    private static func typeText(app: String, _ text: String) -> HTTPResponse {
        let step = ready(app)
        guard let root = step.root else { return refused(step.refusal ?? "not_foreground") }
        var focused = false
        Snapshot.forEach(root) { node, _ in if Snapshot.hasKeyboardFocus(node) { focused = true } }
        if !focused { return refused("no_focus") }
        XCUIApplication(bundleIdentifier: app).typeText(text)
        return ok()
    }

    private static func swipe(app: String, start: CGPoint, end: CGPoint, ms: Int) -> HTTPResponse {
        let step = ready(app)
        guard let root = step.root else { return refused(step.refusal ?? "not_foreground") }
        let screen = CGRect(origin: .zero, size: root.frame.size)
        guard screen.contains(start), screen.contains(end) else { return refused("outside") }
        let origin = XCUIApplication(bundleIdentifier: app).coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        origin.withOffset(CGVector(dx: start.x, dy: start.y))
            .press(forDuration: Double(ms) / 1000, thenDragTo: origin.withOffset(CGVector(dx: end.x, dy: end.y)))
        return ok()
    }

    /// Taps the element Meyar named, under all the checks of a tap, then waits up to a second for the keyboard to go.
    private static func leaveField(app: String, x: Double, y: Double, expect: Named) -> HTTPResponse {
        let pressed = tap(app: app, x: x, y: y, expect: expect)
        guard (pressed.json?["ok"] as? Bool) == true else { return pressed }
        for _ in 0..<10 {
            Thread.sleep(forTimeInterval: 0.1)
            guard let now = Snapshot.root(app: app) else { return refused("unavailable") }
            if ScreenState.keyboardFrame(in: now) == nil { return ok() }
        }
        return refused("unavailable")
    }

    private static func activate(app: String) -> HTTPResponse {
        if ScreenState.appState(app) == "notRunning" { return refused("not_running") }
        XCUIApplication(bundleIdentifier: app).activate()
        return ok()
    }

    /// Opens a link of a scheme the Mac declared (`MEYAR_SCHEMES`). `XCUIDevice.shared.system.open` hands it to the
    /// system without the «Open in ...?» question that `simctl openurl` raises and nothing may answer. (`XCUIApplication.open`
    /// waits for the accessibility of an app it did not launch and fails after about 90 s.) Nothing is pressed, and a
    /// system alert in front refuses it.
    private static func open(app: String, link: String) -> HTTPResponse {
        let declared = (ProcessInfo.processInfo.environment["MEYAR_SCHEMES"] ?? "").split(separator: ",").map(String.init)
        guard link.count <= 300, !link.contains(where: { $0.isWhitespace || $0.asciiValue.map({ $0 < 32 }) == true }),
              let url = URL(string: link), let scheme = url.scheme?.lowercased(), link.lowercased().hasPrefix(scheme + "://"),
              declared.contains(scheme), !refusedSchemes.contains(scheme) else { return refused("bad_body") }
        if ScreenState.appState(app) == "notRunning" { return refused("not_running") }
        if ["alert", "sheet"].contains(ScreenState.read(app: app).modal) { return refused("modal") }
        XCUIDevice.shared.system.open(url)
        return ok()
    }

    /// Presses the point, given in points from the app's top left corner.
    private static func press(_ app: String, _ point: CGPoint) {
        XCUIApplication(bundleIdentifier: app).coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
            .withOffset(CGVector(dx: point.x, dy: point.y)).tap()
    }

    /// The `expect` object of a tap: three strings of at most 200 characters, or nil.
    private static func expectation(_ body: [String: Any]) -> Named? {
        guard let object = body["expect"] as? [String: Any], let kind = object["type"] as? String,
              let identifier = object["identifier"] as? String, let label = object["label"] as? String,
              [kind, identifier, label].allSatisfy({ $0.count <= 200 }) else { return nil }
        return (kind: kind, identifier: identifier, label: label)
    }

    private static func refused(_ reason: String) -> HTTPResponse {
        return HTTPResponse(status: 200, json: ["ok": false, "reason": reason])
    }

    private static func ok() -> HTTPResponse {
        return HTTPResponse(status: 200, json: ["ok": true])
    }

    /// The request body as a JSON object; an empty object when it is not one.
    private static func jsonBody(_ request: HTTPRequest) -> [String: Any] {
        return (try? JSONSerialization.jsonObject(with: request.body) as? [String: Any]) ?? [:]
    }
}

/// Runs a call on the main thread under a deadline. A call still unfinished when another asks, or past its deadline,
/// is answered `busy` at once, so a departed app cannot hang the server.
enum MainThread {
    private static let lock = NSLock()
    private static var pending = false

    /// Runs `body` holding the lock; the flags below are read and written from two threads.
    private static func locked<T>(_ body: () -> T) -> T {
        lock.lock()
        defer { lock.unlock() }
        return body()
    }

    static func run(seconds: Double, _ work: @escaping () -> HTTPResponse) -> HTTPResponse {
        let busyNow = locked { () -> Bool in
            let wasPending = pending
            pending = true
            return wasPending
        }
        if busyNow { return busy() }
        let box = ResultBox()
        let done = DispatchSemaphore(value: 0)
        DispatchQueue.main.async {
            // A call already answered `busy` is not run late: its caller has moved on and would not know.
            let go = MainThread.locked { () -> Bool in
                if box.abandoned { return false }
                box.started = true
                return true
            }
            if go { box.value = work() }
            MainThread.locked { MainThread.pending = false }
            done.signal()
        }
        if done.wait(timeout: .now() + seconds) == .timedOut {
            // Not started yet: it is dropped, and `busy` would be true of it. Started: it goes on and ends later, so a
            // second call must not repeat it. `late` says which, and the Mac asks again after `busy` only.
            let started = locked { () -> Bool in
                box.abandoned = true
                return box.started
            }
            return started ? late() : busy()
        }
        return box.value ?? busy()
    }

    static func busy() -> HTTPResponse {
        return HTTPResponse(status: 503, json: ["ok": false, "reason": "busy"])
    }

    /// The call ran past its deadline after it had started: it goes on and ends later. It is not asked again.
    static func late() -> HTTPResponse { HTTPResponse(status: 503, json: ["ok": false, "reason": "late"]) }
}

/// Carries the answer of a main-thread call back to the thread that waits for it.
final class ResultBox {
    var value: HTTPResponse?
    /// Set when the caller gave up, so a call still waiting in the main queue is dropped.
    var abandoned = false
    /// Set when the call's work began on the main thread.
    var started = false
}

import XCTest

/// The accessibility tree of the app named at start, in reading order. Every read here runs on the main thread.
enum Snapshot {
    static let maxElements = 5_000
    /// Deeper elements are cut and the snapshot says so (fact F13).
    static let maxDepth = 40
    static let maxBytes = 4_000_000

    /// One snapshot of the app's tree. The app's own queries are never used: a query on a gone app ends the runner.
    static func root(app bundleId: String) -> XCUIElementSnapshot? {
        return try? XCUIApplication(bundleIdentifier: bundleId).snapshot()
    }

    /// A tree too big to send comes back empty with `truncated` set.
    static func build(_ root: XCUIElementSnapshot) -> [String: Any] {
        var elements: [[String: Any]] = []
        var truncated = false
        walk(root, depth: 0, parent: nil, out: &elements, truncated: &truncated)
        let json: [String: Any] = ["elements": elements, "truncated": truncated]
        let size = (try? JSONSerialization.data(withJSONObject: json))?.count ?? Int.max
        return size > maxBytes ? ["elements": [], "truncated": true] : json
    }

    /// Calls `body` on every element of the tree in reading order, with the element's depth.
    static func forEach(_ root: XCUIElementSnapshot, _ body: (XCUIElementSnapshot, Int) -> Void) {
        body(root, 0)
        visit(root, 1, body)
    }

    /// The deepest element whose frame holds the point (the last in reading order on a tie), cleaned as the Mac cleans.
    static func deepest(_ root: XCUIElementSnapshot, at point: CGPoint)
        -> (kind: String, identifier: String, label: String, enabled: Bool)? {
        var best: (kind: String, identifier: String, label: String, enabled: Bool)?
        var bestDepth = -1
        forEach(root) { node, depth in
            let frame = node.frame
            guard depth >= bestDepth, frame.width > 0, frame.height > 0, frame.contains(point) else { return }
            best = (kind: typeName(node.elementType), identifier: clean(node.identifier),
                    label: clean(node.label), enabled: node.isEnabled)
            bestDepth = depth
        }
        return best
    }

    /// The Mac's cleaning of an outline value (`clean` in packages/checks/src/ios/types.ts): separators and white
    /// space become one space, control characters and direction marks are removed, and the ends are trimmed.
    static func clean(_ text: String) -> String {
        var words: [String] = []
        var word = ""
        for scalar in text.unicodeScalars {
            let v = scalar.value
            let separator = [0x09, 0x0A, 0x0B, 0x0C, 0x0D].contains(v)
            let control = v < 0x20 || (v >= 0x7F && v <= 0x9F)
            let mark = v == 0x061C || (0x200B...0x200F).contains(v) || (0x202A...0x202E).contains(v)
                || (0x2066...0x2069).contains(v) || v == 0xFEFF
            if mark || (control && !separator) { continue }
            if separator || scalar.properties.isWhitespace {
                if !word.isEmpty { words.append(word) }
                word = ""
            } else {
                word.unicodeScalars.append(scalar)
            }
        }
        if !word.isEmpty { words.append(word) }
        return words.joined(separator: " ")
    }

    private static func visit(_ node: XCUIElementSnapshot, _ depth: Int, _ body: (XCUIElementSnapshot, Int) -> Void) {
        for child in node.children {
            body(child, depth)
            visit(child, depth + 1, body)
        }
    }

    /// Adds the node and its children in order; the node's index is its position in `out`.
    private static func walk(_ node: XCUIElementSnapshot, depth: Int, parent: Int?,
                             out: inout [[String: Any]], truncated: inout Bool) {
        let index = out.count
        out.append(describe(node, index: index, depth: depth, parent: parent))
        var childIndexes: [Int] = []
        if depth >= maxDepth {
            if !node.children.isEmpty { truncated = true }
        } else {
            for child in node.children {
                if out.count >= maxElements {
                    truncated = true
                    break
                }
                childIndexes.append(out.count)
                walk(child, depth: depth + 1, parent: index, out: &out, truncated: &truncated)
            }
        }
        out[index]["children"] = childIndexes
    }

    private static func describe(_ node: XCUIElementSnapshot, index: Int, depth: Int, parent: Int?) -> [String: Any] {
        let secure = node.elementType == .secureTextField
        let frame = node.frame
        let parentValue: Any = parent.map { $0 as Any } ?? NSNull()
        // A secure field never sends its value.
        let valueText: Any = secure ? NSNull() : text(node.value)
        let placeholder: Any = node.placeholderValue.map { $0 as Any } ?? NSNull()
        return [
            "order": index, "depth": depth, "parent": parentValue, "children": [Int](),
            "type": typeName(node.elementType), "identifier": node.identifier, "label": node.label,
            "value": valueText, "placeholder": placeholder,
            "frame": ["x": Double(frame.origin.x), "y": Double(frame.origin.y),
                      "width": Double(frame.size.width), "height": Double(frame.size.height)],
            "enabled": node.isEnabled, "selected": node.isSelected, "focused": hasKeyboardFocus(node), "secure": secure,
        ]
    }

    /// Whether the element is the one the keyboard types into. `hasFocus` is the focus engine's flag and stays false for a text
    /// field with the keyboard up (spike, Mac probe 2026-12-07); `hasKeyboardFocus` says it, read by key because the snapshot's
    /// public type does not declare it. A snapshot that does not answer the key is not focused.
    static func hasKeyboardFocus(_ node: XCUIElementSnapshot) -> Bool {
        let key = "hasKeyboardFocus"
        guard let object = (node as AnyObject) as? NSObject, object.responds(to: NSSelectorFromString(key)) else { return false }
        return (object.value(forKey: key) as? NSNumber)?.boolValue ?? false
    }

    private static func text(_ value: Any?) -> Any {
        if let string = value as? String { return string }
        if let number = value as? NSNumber { return number.stringValue }
        return NSNull()
    }

    /// Each type the helper names, as the Mac reads it. Other types are "other".
    private static let names: [(XCUIElement.ElementType, String)] = [
        (.application, "application"), (.window, "window"), (.button, "button"), (.link, "link"),
        (.switch, "switch"), (.toggle, "toggle"), (.checkBox, "checkBox"),
        (.radioButton, "radioButton"), (.segmentedControl, "segmentedControl"),
        (.textField, "textField"), (.secureTextField, "secureTextField"),
        (.searchField, "searchField"), (.textView, "textView"), (.staticText, "staticText"),
        (.image, "image"), (.scrollView, "scrollView"), (.table, "table"),
        (.collectionView, "collectionView"), (.cell, "cell"),
    ]

    private static func typeName(_ type: XCUIElement.ElementType) -> String {
        return names.first { $0.0 == type }?.1 ?? "other"
    }
}

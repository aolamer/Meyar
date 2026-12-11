import Foundation
import os

// The analytics lines the app writes, in the form the Firebase SDK writes its debug lines (research 12 of spec 008).
// The app has no Firebase SDK and must not get one: it only writes these messages, through os_log, under the SDK's
// subsystem and category, so a log filter built for the SDK reads them too. Nothing is written unless the app was
// launched with the debug argument or the debug user default is set, as the SDK writes its lines only then.
enum Analytics {
    static let subsystem = "com.google.firebase"
    static let category = "[FirebaseAnalytics]"
    static let debugArgument = "-FIRAnalyticsDebugEnabled"
    static let debugDefault = "/google/firebase/debug_mode"

    // The VAT rate in Saudi Arabia; prices include it, so the VAT in an amount is amount * 15 / 115.
    static let vatPercent = 15

    private static let logger = Logger(subsystem: subsystem, category: category)

    static var debugOn: Bool {
        ProcessInfo.processInfo.arguments.contains(debugArgument)
            || UserDefaults.standard.bool(forKey: debugDefault)
    }

    // A screen opened.
    static func screenView(_ screen: String) {
        // The parameter names the app gives a logged screen_view, as the Android demo app does.
        write("screen_view (_vs)", [
            ("screen_name", screen),
            ("screen_class", screen),
        ])
    }

    // A product's page loaded.
    static func viewItem(_ product: ProductDetail, switches: Switches) {
        var params: [(String, String)] = [
            ("currency", "SAR"),
            ("value", amount(product.priceHalalas, switches)),
        ]
        // The missing-param bug sends the event with an empty list of items, so the event is there and its item is not.
        let listed = switches.bug("track-missing-param")
            ? "[]"
            : items([(product.slug, product.name, product.priceHalalas, 1)])
        params.append(("items", listed))
        write("view_item", params)
    }

    // A product was put in the cart. The missing-add-to-cart bug sends nothing for it.
    static func addToCart(_ product: ProductDetail, switches: Switches) {
        if switches.bug("track-missing-add-to-cart") {
            return
        }
        write("add_to_cart", [
            ("currency", "SAR"),
            ("value", amount(product.priceHalalas, switches)),
            ("items", items([(product.slug, product.name, product.priceHalalas, 1)])),
        ])
    }

    // The checkout opened with the figures the store computed.
    static func beginCheckout(_ figures: CheckoutFigures, switches: Switches) {
        let lines = figures.lines.map { line in
            (line.slug, line.name, line.unitHalalas, line.quantity)
        }
        write("begin_checkout", [
            ("currency", "SAR"),
            ("value", amount(figures.itemsHalalas, switches)),
            ("items", items(lines)),
        ])
    }

    // One message: the header line, one `name = value;` line per parameter, and the closing brace. The message is
    // public, so a log stream on the Simulator shows the text rather than <private>.
    private static func write(_ name: String, _ params: [(String, String)]) {
        guard debugOn else {
            return
        }
        var text = "[FirebaseAnalytics][I-ACS023051] Logging event: origin, name, params: app, \(name), {"
        for (key, value) in params {
            text += "\n  \(key) = \(value);"
        }
        text += "\n}"
        logger.info("\(text, privacy: .public)")
    }

    // The amount in riyals, two decimals. The bug without VAT takes the VAT out of the amount, the same figure the
    // demo store's tag sends (round(halalas * 15 / 115) of VAT).
    private static func amount(_ halalas: Int, _ switches: Switches) -> String {
        var shown = halalas
        if switches.bug("track-value-without-vat") {
            let vat = Int((Double(halalas) * Double(vatPercent) / Double(100 + vatPercent)).rounded())
            shown = halalas - vat
        }
        return String(format: "%.2f", Double(shown) / 100)
    }

    // The items as one nested list: each item is a set of `key = value` pairs, the shape research 12 leaves open.
    private static func items(_ lines: [(String, String, Int, Int)]) -> String {
        let parts = lines.map { slug, name, priceHalalas, quantity in
            "{ item_id = \(slug); item_name = \(name); price = \(String(format: "%.2f", Double(priceHalalas) / 100)); quantity = \(quantity) }"
        }
        return "[" + parts.joined(separator: ", ") + "]"
    }
}

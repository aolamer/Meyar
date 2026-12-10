import Foundation

// The screens of the store. The home screen is the root of the navigation stack; the path holds the other screens
// in the order the user opened them.
enum Route: Hashable {
    case home
    case product(String)
    case cart
    case checkout
    case checkoutPhone
    case checkoutAddress
    case payment
}

// Maps a meyardemo:// link to a screen. The app accepts exactly these links: meyardemo://home, product/<slug>,
// cart, checkout, checkout_phone, checkout_address and payment. Any other link gives nil.
enum DeepLink {
    static let scheme = "meyardemo"

    static func route(for url: URL) -> Route? {
        // The host names of these links contain underscores, which a URL parser may not keep as a host, so the
        // text after the scheme is split by hand.
        let text = url.absoluteString
        guard let separator = text.range(of: "://") else {
            return nil
        }
        let found = String(text[text.startIndex..<separator.lowerBound]).lowercased()
        guard found == scheme else {
            return nil
        }
        var rest = String(text[separator.upperBound...])
        if let cut = rest.firstIndex(where: { $0 == "?" || $0 == "#" }) {
            rest = String(rest[rest.startIndex..<cut])
        }
        let parts = rest.split(separator: "/", omittingEmptySubsequences: true).map { String($0) }

        if parts.count == 2 && parts[0] == "product" {
            return .product(parts[1].removingPercentEncoding ?? parts[1])
        }
        guard parts.count == 1 else {
            return nil
        }
        switch parts[0] {
        case "home":
            return .home
        case "cart":
            return .cart
        case "checkout":
            return .checkout
        case "checkout_phone":
            return .checkoutPhone
        case "checkout_address":
            return .checkoutAddress
        case "payment":
            return .payment
        default:
            return nil
        }
    }
}

// The navigation path of the store. A link replaces the path: the screen it names is the only one pushed on top of
// home, as the Android app starts each link from a fresh stack.
@MainActor
final class Navigator: ObservableObject {
    @Published var path: [Route] = []

    func go(_ route: Route) {
        path.append(route)
    }

    func open(_ url: URL) {
        guard let route = DeepLink.route(for: url) else {
            return
        }
        if route == .home {
            path = []
        } else {
            path = [route]
        }
    }
}

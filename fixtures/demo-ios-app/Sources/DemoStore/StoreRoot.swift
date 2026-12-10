import SwiftUI

// The root view of the store. It reads the switches once and shows nothing else until they are in. Then it shows
// the navigation stack, starting at home, and the meyardemo:// links open their screens through onOpenURL.
// The app's entry point hands this view to its window as the root.
struct StoreRoot: View {
    @StateObject private var session = StoreSession()
    @StateObject private var navigator = Navigator()

    var body: some View {
        content
            .environment(\.layoutDirection, direction)
            .environment(\.locale, Locale(identifier: "ar"))
            .environmentObject(navigator)
            .task {
                await session.start()
            }
            .onOpenURL { url in
                navigator.open(url)
            }
    }

    // Right to left, unless the ltr-layout switch is on; then the whole scene is left to right.
    private var direction: LayoutDirection {
        if session.switches?.bug("ltr-layout") == true {
            return .leftToRight
        }
        return .rightToLeft
    }

    @ViewBuilder
    private var content: some View {
        if let switches = session.switches {
            NavigationStack(path: $navigator.path) {
                HomeScreen(switches: switches)
                    .navigationDestination(for: Route.self) { route in
                        destination(for: route, switches: switches)
                    }
            }
        } else {
            LoadingText()
        }
    }

    @ViewBuilder
    private func destination(for route: Route, switches: Switches) -> some View {
        switch route {
        case .home:
            HomeScreen(switches: switches)
        case .product(let slug):
            ProductScreen(switches: switches, slug: slug)
        case .cart:
            CartScreen(switches: switches)
        case .checkout:
            CheckoutScreen(switches: switches)
        case .checkoutPhone:
            CheckoutPhoneScreen()
        case .checkoutAddress:
            CheckoutAddressScreen()
        case .payment:
            PaymentScreen()
        }
    }
}

// Holds the switches for the whole session: loaded once, on the first appearance of the root.
@MainActor
final class StoreSession: ObservableObject {
    @Published private(set) var switches: Switches?
    private var started = false

    func start() async {
        if started {
            return
        }
        started = true
        switches = await Switches.load()
    }
}

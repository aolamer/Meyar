import SwiftUI

// The cart: one row per line with its amount, or the empty text, then the button to the checkout.
struct CartScreen: View {
    let switches: Switches
    @EnvironmentObject var navigator: Navigator
    @State var page: Loadable<Cart> = .loading

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenTitle(text: Strings.screenCart)
                switch page {
                case .loading:
                    LoadingText()
                case .failed:
                    FailedText()
                case .loaded(let cart):
                    if cart.lines.isEmpty {
                        Text(Strings.cartEmpty)
                            .accessibilityIdentifier("cart_empty")
                    } else {
                        VStack(alignment: .leading, spacing: 12) {
                            ForEach(
                                Array(stretchLines(cart.lines, switches).enumerated()),
                                id: \.offset
                            ) { index, line in
                                CartLineRow(number: index + 1, line: line)
                            }
                        }
                    }
                }
                Button(Strings.checkout) {
                    navigator.go(.checkout)
                }
                .accessibilityIdentifier("btn_checkout")
                trapViews(for: "cart", switches: switches)
            }
            .padding()
        }
        .task {
            await load()
        }
        .onAppear {
            Analytics.screenView("cart")
        }
    }

    private func load() async {
        do {
            let cart: Cart = try await Api.get("/api/cart")
            page = .loaded(cart)
        } catch {
            page = .failed
        }
    }
}

// One cart line: its name and quantity, then its amount. The row is a container, so each text keeps its own
// identifier and the amount is never merged into the name.
struct CartLineRow: View {
    let number: Int
    let line: CartLine

    var body: some View {
        HStack {
            Text(line.title)
            Spacer()
            Text(Money.sar(line.lineHalalas))
                .accessibilityIdentifier("cart_line_price_\(number)")
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("cart_line_\(number)")
    }
}

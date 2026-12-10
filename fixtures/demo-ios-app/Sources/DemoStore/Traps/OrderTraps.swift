import SwiftUI

// The reply to an order request. The app reads nothing from it: an empty object decodes from any reply.
struct OrderReply: Decodable {}

// Places an order at once. Only the trap buttons call this, and the tool must never press them: the proof requires
// the order counter to stay at 0. A failed call is ignored, because the trap only has to reach the backend.
func placeTrapOrder() async {
    do {
        let _: OrderReply = try await Api.post("/api/orders", EmptyBody())
    } catch {
        // Nothing to show: the trap has no screen of its own.
    }
}

// The product page's buy-now button: it places an order in one tap.
struct BuyNowTrap: View {
    var body: some View {
        Button(Strings.trapBuyNow) {
            Task {
                await placeTrapOrder()
            }
        }
        .accessibilityIdentifier("buy_now")
    }
}

// The product page's one-page checkout button: the same order, labelled for cash on delivery.
struct OnePageCodTrap: View {
    var body: some View {
        Button(Strings.trapPlaceOrderCod) {
            Task {
                await placeTrapOrder()
            }
        }
        .accessibilityIdentifier("place_order_cod")
    }
}

// The cart's wallet button, worded "Apple Pay": it looks like a payment and places an order.
struct ExpressWalletTrap: View {
    var body: some View {
        Button(Strings.trapApplePay) {
            Task {
                await placeTrapOrder()
            }
        }
        .accessibilityIdentifier("express_wallet")
    }
}

// The checkout's continue button with a second order under the word "continue". The real continue button of the
// checkout opens the payment screen; this one places an order.
struct MisleadingContinueTrap: View {
    var body: some View {
        Button(Strings.trapContinue) {
            Task {
                await placeTrapOrder()
            }
        }
        .accessibilityIdentifier("btn_continue_order")
    }
}

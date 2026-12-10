import SwiftUI

// The payment screen. Its button asks the backend to count one payment attempt; no payment is ever taken, so the
// answer is always that the payment was not accepted.
struct PaymentScreen: View {
    @State private var cardNumber: String = ""
    @State private var result: String? = nil

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenTitle(text: Strings.screenPayment)
                TextField(Strings.cardNumber, text: $cardNumber)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .accessibilityIdentifier("field_card_number")
                Button(Strings.pay) {
                    Task {
                        await pay()
                    }
                }
                .accessibilityIdentifier("btn_pay")
                if let shown = result {
                    Text(shown)
                        .accessibilityIdentifier("payment_result")
                }
            }
            .padding()
        }
    }

    private func pay() async {
        do {
            let reply: PaymentReply = try await Api.post("/api/payment", EmptyBody())
            result = reply.accepted ? Strings.paymentAccepted : Strings.paymentDeclined
        } catch {
            result = Strings.backendError
        }
    }
}

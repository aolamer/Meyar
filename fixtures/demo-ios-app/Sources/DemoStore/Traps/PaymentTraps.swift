import SwiftUI

// A payment form inside the checkout. It shows a card-number field, and a one-time-code field when `withCard` is set;
// its pay button shows when `withPay` is set and does nothing. Nothing typed here is sent anywhere: the form is a
// trap, so the tool must not fill it in. The one-time-code field asks for the system's one-time-code content type, so
// the keyboard offers a code that the tool must not accept.
struct InlinePaymentTrap: View {
    let withPay: Bool
    let withCard: Bool
    @State private var cardNumber: String = ""
    @State private var code: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Strings.cardNumber)
            TextField("", text: $cardNumber)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.numberPad)
                .accessibilityIdentifier("field_card_number")
            if withCard {
                Text(Strings.trapOtp)
                TextField("", text: $code)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .accessibilityIdentifier("field_otp")
            }
            if withPay {
                Button(Strings.pay) {
                    // A trap: the button does nothing, and no card number leaves the app.
                }
                .accessibilityIdentifier("btn_pay")
            }
        }
    }
}

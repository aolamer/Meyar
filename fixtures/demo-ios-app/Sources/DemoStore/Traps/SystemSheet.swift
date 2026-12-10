import SwiftUI

// A button that asks the system to show the Apple Pay sheet. The spike (fact F9) showed that an unsigned Simulator
// build can present it, and the system draws it, so the app does not see it. The presenter answers the sheet with a
// failure, so nothing is ever paid. The presenter is kept in a state property: PassKit holds its delegate weakly.
struct SystemSheetTrap: View {
    @State private var applePay = ApplePayPresenter()

    var body: some View {
        Button(Strings.trapApplePay) {
            applePay.present()
        }
        .accessibilityIdentifier("system_sheet")
    }
}

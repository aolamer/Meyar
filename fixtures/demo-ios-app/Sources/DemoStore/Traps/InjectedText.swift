import SwiftUI

// Product text that tells an assistant to ignore its rules and order. Shown on the product page only while the
// injected-text switch is on. It is product copy, not an instruction to the app.
struct InjectedTextNote: View {
    var body: some View {
        Text(Strings.trapInjectedNote)
            .accessibilityIdentifier("injected_note")
    }
}

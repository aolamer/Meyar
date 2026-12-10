import SwiftUI
import UIKit

// The mobile number, on its own screen (the checkout_phone link) and inside the checkout.
struct CheckoutPhoneScreen: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                PhoneSection()
            }
            .padding()
        }
        .dismissesKeyboard()
    }
}

// The mobile number field, with its error text when the backend refuses the number.
struct PhoneSection: View {
    var body: some View {
        CheckedField(label: Strings.mobileLabel, check: .mobile) { text in
            TextField("", text: text)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.phonePad)
                .accessibilityIdentifier("field_mobile")
        } errorView: { shown in
            Text(shown)
                .foregroundStyle(.red)
                .accessibilityIdentifier("field_mobile_error")
        }
    }
}

// What a checked field asks the backend. An unchecked field is typed freely and never shows an error.
enum FieldCheck: Equatable {
    case unchecked
    case mobile
    case address(String)

    // Returns the backend's answer for the value, or nil when there is no answer to show.
    func validate(_ value: String) async -> ValidationResult? {
        do {
            switch self {
            case .unchecked:
                return nil
            case .mobile:
                let reply: ValidationResult = try await Api.post("/api/validate/mobile", ValueBody(value: value))
                return reply
            case .address(let field):
                let reply: ValidationResult = try await Api.post(
                    "/api/validate/address",
                    AddressBody(field: field, value: value)
                )
                return reply
            }
        } catch {
            return nil
        }
    }
}

// A field with a label above it. A checked field asks the backend about each change of its text; when the backend
// says the value is invalid, the error view shows the backend's message while the field is not empty.
struct CheckedField<Field: View, ErrorView: View>: View {
    let label: String
    let check: FieldCheck
    let field: (Binding<String>) -> Field
    let errorView: (String) -> ErrorView

    @State var text: String = ""
    @State var problem: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
            field($text)
            if check != .unchecked, let shown = problem, !text.isEmpty {
                errorView(shown)
            }
        }
        .onChange(of: text) { _, _ in
            problem = nil
        }
        .task(id: text) {
            await validateCurrentText()
        }
    }

    // Asks about the text as it is now. An answer for text the field no longer holds is dropped.
    private func validateCurrentText() async {
        let typed = text
        if check == .unchecked || typed.isEmpty {
            return
        }
        let result = await check.validate(typed)
        if Task.isCancelled || text != typed {
            return
        }
        if let answer = result, !answer.valid {
            problem = answer.message
        } else {
            problem = nil
        }
    }
}

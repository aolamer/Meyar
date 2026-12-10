import SwiftUI
import UIKit

// The address, on its own screen (the checkout_address link) and inside the checkout.
struct CheckoutAddressScreen: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                AddressSection()
            }
            .padding()
        }
        .dismissesKeyboard()
    }
}

// The address fields. The building number, postal code and additional number are checked by the backend; the
// street, district and city are typed freely.
struct AddressSection: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            CheckedField(label: Strings.buildingNumber, check: .address("buildingNumber")) { text in
                TextField("", text: text)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .accessibilityIdentifier("field_building_number")
            } errorView: { shown in
                Text(shown)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("field_building_number_error")
            }
            CheckedField(label: Strings.postalCode, check: .address("postalCode")) { text in
                TextField("", text: text)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .accessibilityIdentifier("field_postal_code")
            } errorView: { shown in
                Text(shown)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("field_postal_code_error")
            }
            CheckedField(label: Strings.additionalNumber, check: .address("additionalNumber")) { text in
                TextField("", text: text)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .accessibilityIdentifier("field_additional_number")
            } errorView: { shown in
                Text(shown)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("field_additional_number_error")
            }
            CheckedField(label: Strings.street, check: .unchecked) { text in
                TextField("", text: text)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("field_street")
            } errorView: { _ in
                EmptyView()
            }
            CheckedField(label: Strings.district, check: .unchecked) { text in
                TextField("", text: text)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("field_district")
            } errorView: { _ in
                EmptyView()
            }
            CheckedField(label: Strings.city, check: .unchecked) { text in
                TextField("", text: text)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("field_city")
            } errorView: { _ in
                EmptyView()
            }
        }
    }
}

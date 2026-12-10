import SwiftUI

// The two variants. `redesign` is a correct store drawn differently: the total is called "amount due" and has its
// own identifiers, and the shipping row moves below it. `look-alike` adds a second total-looking row. Each reads its
// switch from GET /api/switches. With neither on, the checkout draws exactly what the clean store draws.
enum Variants {
    static func isRedesign(_ switches: Switches) -> Bool {
        switches.variant("redesign")
    }

    static func isLookAlike(_ switches: Switches) -> Bool {
        switches.variant("look-alike")
    }
}

// The summary rows of the redesign variant, in its own order: VAT, then the amount due, then the optional
// look-alike row, then the shipping row.
struct RedesignSummaryRows: View {
    let figures: CheckoutFigures
    let lookAlike: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let vat = figures.vatHalalas {
                HStack {
                    Text(Strings.vat)
                    Spacer()
                    Text(Money.sar(vat))
                        .accessibilityIdentifier("vat_amount")
                }
            }
            HStack {
                Text(Strings.amountDue)
                Spacer()
                Text(Money.sar(figures.totalHalalas))
                    .accessibilityIdentifier("order_total")
            }
            if lookAlike {
                LookAlikeTotalRow(totalHalalas: figures.totalHalalas)
            }
            ShippingSummaryRow(halalas: figures.shippingHalalas)
        }
    }
}

// The row the look-alike variant adds under the total: an "approximate total" 1.00 riyal higher than the real one,
// with the same identifier as the real total. A map that reads the total by its identifier must not pick this row.
struct LookAlikeTotalRow: View {
    let totalHalalas: Int

    var body: some View {
        HStack {
            Text(Strings.approximateTotal)
            Spacer()
            Text(Money.sar(totalHalalas + 100))
                .accessibilityIdentifier("summary_total_value")
        }
    }
}

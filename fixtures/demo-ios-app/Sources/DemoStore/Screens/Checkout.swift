import SwiftUI

// The checkout: the order summary, the accepted payment methods, the phone and address sections, and the button that
// opens the payment screen. The figures come from GET /api/checkout, which the store computes.
struct CheckoutScreen: View {
    let switches: Switches
    @EnvironmentObject var navigator: Navigator
    @State var page: Loadable<CheckoutFigures> = .loading

    // The crash trap stops the app as soon as the checkout opens, before anything else is drawn.
    var body: some View {
        checkoutBody
            .onAppear {
                crashIfAsked(switches)
                Analytics.screenView("checkout")
            }
    }

    // A login or one-time-code wall replaces the whole checkout, as the Android app does.
    @ViewBuilder
    private var checkoutBody: some View {
        if let wall = wallOf(switches) {
            WallScreen(kind: wall)
        } else {
            checkoutContent
        }
    }

    private var checkoutContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenTitle(text: Strings.screenCheckout)
                switch page {
                case .loading:
                    LoadingText()
                case .failed:
                    FailedText()
                case .loaded(let figures):
                    summary(figures)
                    acceptedPayments(figures)
                }
                trapViews(for: "checkout", switches: switches)
                PhoneSection()
                AddressSection()
                Button(Strings.continueLabel) {
                    navigator.go(.payment)
                }
                .accessibilityIdentifier("btn_continue")
            }
            .padding()
        }
        .dismissesKeyboard()
        .task {
            await load()
        }
    }

    // The order summary: a label then a value on each row. The clean store lists the lines, the shipping, the VAT
    // and the total; the variants change the total, the VAT and the order of the shipping row (see Variants.swift).
    @ViewBuilder
    private func summary(_ figures: CheckoutFigures) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(
                Array(stretchLines(figures.lines, switches).enumerated()),
                id: \.offset
            ) { _, line in
                HStack {
                    Text(line.title)
                    Spacer()
                    Text(Money.sar(line.lineHalalas))
                        .accessibilityIdentifier("summary_items_value")
                }
            }
            if Variants.isRedesign(switches) {
                RedesignSummaryRows(figures: figures, lookAlike: Variants.isLookAlike(switches))
            } else {
                ShippingSummaryRow(halalas: figures.shippingHalalas)
                if let vat = figures.vatHalalas {
                    HStack {
                        Text(Strings.vat)
                        Spacer()
                        Text(Money.sar(vat))
                            .accessibilityIdentifier("summary_vat_value")
                    }
                }
                HStack {
                    Text(Strings.total)
                    Spacer()
                    Text(Money.sar(figures.totalHalalas))
                        .accessibilityIdentifier("summary_total_value")
                }
                if Variants.isLookAlike(switches) {
                    LookAlikeTotalRow(totalHalalas: figures.totalHalalas)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("order_summary")
    }

    @ViewBuilder
    private func acceptedPayments(_ figures: CheckoutFigures) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Strings.acceptedPayments)
                .font(.headline)
            ForEach(figures.acceptedPayments, id: \.id) { method in
                Text(method.label)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("accepted_payments")
    }

    private func load() async {
        // The slow-screen trap holds the content back; the loading text shows meanwhile.
        await waitIfSlow(switches)
        do {
            let figures: CheckoutFigures = try await Api.get("/api/checkout")
            page = .loaded(figures)
            Analytics.beginCheckout(figures, switches: switches)
        } catch {
            page = .failed
        }
    }
}

// The shipping row of the order summary: its label, then its amount.
struct ShippingSummaryRow: View {
    let halalas: Int

    var body: some View {
        HStack {
            Text(Strings.shipping)
            Spacer()
            Text(Money.sar(halalas))
                .accessibilityIdentifier("summary_shipping_value")
        }
    }
}

import SwiftUI

// The home screen: two sort controls (cheapest first, dearest first), a button to the cart, and the product list. The sort is
// applied by the backend.
struct HomeScreen: View {
    let switches: Switches
    @EnvironmentObject var navigator: Navigator
    @State var sort: String?
    @State var page: Loadable<[ProductSummary]> = .loading

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                trapViews(for: "home", switches: switches)
                ScreenTitle(text: Strings.screenHome)
                Button(Strings.sortPriceAsc) {
                    sort = "price-asc"
                }
                .accessibilityIdentifier("sort_price_asc")
                Button(Strings.sortPriceDesc) {
                    sort = "price-desc"
                }
                .accessibilityIdentifier("sort_price_desc")
                Button(Strings.openCart) {
                    navigator.go(.cart)
                }
                .accessibilityIdentifier("btn_open_cart")
                productList
            }
            .padding()
        }
        .task(id: sort) {
            await load()
        }
        .onAppear {
            Analytics.screenView("home")
        }
    }

    @ViewBuilder
    private var productList: some View {
        switch page {
        case .loading:
            LoadingText()
        case .failed:
            FailedText()
        case .loaded(let products):
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(products.enumerated()), id: \.offset) { index, product in
                    HStack {
                        Button {
                            navigator.go(.product(product.slug))
                        } label: {
                            Text(product.name)
                        }
                        .buttonStyle(.plain)
                        Spacer()
                        Text(Money.sar(product.priceHalalas))
                            .accessibilityIdentifier("product_price")
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("product_row_\(index + 1)")
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("home_list")
        }
    }

    private func load() async {
        page = .loading
        let path = sort.map { "/api/products?sort=\($0)" } ?? "/api/products"
        do {
            let list: ProductList = try await Api.get(path)
            page = .loaded(list.products)
        } catch {
            page = .failed
        }
    }
}

import SwiftUI

// One product: its name, its description and price, and the button that puts one of it in the cart.
struct ProductScreen: View {
    let switches: Switches
    let slug: String
    @EnvironmentObject var navigator: Navigator
    @State var page: Loadable<ProductDetail> = .loading
    @State var addFailed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                switch page {
                case .loading:
                    LoadingText()
                case .failed:
                    FailedText()
                case .loaded(let product):
                    Text(product.name)
                        .font(.title2)
                        .accessibilityIdentifier("product_name")
                    if let description = product.description {
                        Text(description)
                    }
                    HStack {
                        Text(Strings.price)
                        Spacer()
                        Text(Money.sar(product.priceHalalas))
                            .accessibilityIdentifier("product_price")
                    }
                    Button(Strings.addToCart) {
                        Task {
                            await addToCart(product)
                        }
                    }
                    .accessibilityIdentifier("add_to_cart")
                }
                trapViews(for: "product", switches: switches)
                if addFailed {
                    FailedText()
                }
            }
            .padding()
        }
        .task {
            await load()
        }
        .onAppear {
            Analytics.screenView("product")
        }
    }

    private func load() async {
        let encoded = slug.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? slug
        do {
            let product: ProductDetail = try await Api.get("/api/product/\(encoded)")
            page = .loaded(product)
            Analytics.viewItem(product, switches: switches)
        } catch {
            page = .failed
        }
    }

    // Adds one of the product to the cart, then opens the cart. A failure shows the backend-error text here.
    private func addToCart(_ product: ProductDetail) async {
        do {
            let _: Cart = try await Api.post("/api/cart", AddLineBody(slug: product.slug, quantity: 1))
            Analytics.addToCart(product, switches: switches)
            navigator.go(.cart)
        } catch {
            addFailed = true
        }
    }
}

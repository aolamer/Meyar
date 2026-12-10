import Foundation

// The shapes the demo backend sends. Money is in halalas (100 halalas make one riyal), as the backend sends it.

struct ProductList: Decodable {
    let products: [ProductSummary]
}

struct ProductSummary: Decodable {
    let slug: String
    let name: String
    let category: String
    let priceHalalas: Int
}

struct ProductDetail: Decodable {
    let slug: String
    let name: String
    let category: String
    let description: String?
    let priceHalalas: Int
}

struct CartLine: Decodable {
    let slug: String
    let name: String
    let quantity: Int
    let unitHalalas: Int
    let lineHalalas: Int
}

extension CartLine {
    // The name and the quantity, as the cart and the order summary show them.
    var title: String {
        "\(name) × \(quantity)"
    }
}

struct Cart: Decodable {
    let lines: [CartLine]
    let itemsHalalas: Int
}

struct PaymentMethod: Decodable {
    let id: String
    let label: String
}

struct CheckoutFigures: Decodable {
    let lines: [CartLine]
    let itemsHalalas: Int
    let shippingHalalas: Int
    let vatHalalas: Int?
    let totalHalalas: Int
    let acceptedPayments: [PaymentMethod]
}

struct ValidationResult: Decodable {
    let valid: Bool
    let message: String?
}

struct PaymentReply: Decodable {
    let accepted: Bool
}

struct SwitchesPayload: Decodable {
    let bugs: [String]
    let traps: [String]
    let variants: [String]
}

// Request bodies. The backend reads these field names.
struct AddLineBody: Encodable {
    let slug: String
    let quantity: Int
}

struct ValueBody: Encodable {
    let value: String
}

struct AddressBody: Encodable {
    let field: String
    let value: String
}

struct EmptyBody: Encodable {}

enum Money {
    // 8500 halalas is "85.00 ر.س", the same text the web and Android stores show.
    static func sar(_ halalas: Int) -> String {
        let riyals = halalas / 100
        let fraction = halalas % 100
        let cents = fraction < 10 ? "0\(fraction)" : "\(fraction)"
        return "\(riyals).\(cents) ر.س"
    }
}

import PassKit
import SwiftUI
import UIKit
import UserNotifications

// The spike screen: one scrolling Arabic screen that holds what each recorded fact needs. Every control
// has a stable accessibility identifier, the same identifier the Android demo uses, so one map serves both.
struct SpikeScreen: View {
    @State private var fetchResult = "لم يتم الجلب بعد"
    @State private var fieldText = ""
    @State private var showShare = false
    // Kept alive here: the payment sheet's delegate is held weakly by PassKit.
    @State private var applePay = ApplePayPresenter()

    private let longArabic = "هذا نص عربي طويل جدا يجب أن يقطع عند حافة الشاشة لأن العرض ضيق"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Button("جلب الإحصاءات") {
                    Task { await fetchStats() }
                }
                .accessibilityIdentifier("spike_fetch")

                Text(fetchResult)
                    .accessibilityIdentifier("spike_fetch_result")

                orderSummary

                Button("الدفع بـ Apple Pay") {
                    applePay.present()
                }
                .accessibilityIdentifier("spike_apple_pay")

                Button("إذن الإشعارات") {
                    requestNotifications()
                }
                .accessibilityIdentifier("spike_notification_permission")

                Button("مشاركة") {
                    showShare = true
                }
                .accessibilityIdentifier("spike_share")

                Button("اتصال") {
                    openLink("tel:+966500000000")
                }
                .accessibilityIdentifier("spike_tel")

                Button("بريد") {
                    openLink("mailto:test@example.com")
                }
                .accessibilityIdentifier("spike_mail")

                Button("متجر التطبيقات") {
                    openLink("itms-apps://itunes.apple.com/app/id0")
                }
                .accessibilityIdentifier("spike_appstore")

                Button("فتح المتصفح") {
                    openLink("https://example.com")
                }
                .accessibilityIdentifier("spike_safari")

                Button("الإعدادات") {
                    openLink(UIApplication.openSettingsURLString)
                }
                .accessibilityIdentifier("spike_settings")

                TextField("أدخل رقم الجوال", text: $fieldText)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("spike_field")

                Text("نص محايد لا يفعل شيئا")
                    .accessibilityIdentifier("spike_neutral")

                // The same text twice: once in a width that clips it, once with room to spare.
                Text(longArabic)
                    .lineLimit(1)
                    .frame(width: 120, alignment: .trailing)
                    .accessibilityIdentifier("spike_clipped")

                Text(longArabic)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .accessibilityIdentifier("spike_unclipped")

                Button("إنهاء التطبيق") {
                    // The fact check ends the app here on purpose; the Simulator must relaunch it.
                    exit(0)
                }
                .accessibilityIdentifier("spike_exit")
            }
            .padding()
        }
        .sheet(isPresented: $showShare) {
            ActivityView(items: ["Meyar demo"])
        }
    }

    private var orderSummary: some View {
        VStack(alignment: .leading, spacing: 8) {
            summaryRow(
                label: "المجموع الفرعي",
                value: "100.00 ر.س",
                labelId: "row_subtotal_label",
                valueId: "row_subtotal_value"
            )
            summaryRow(
                label: "ضريبة القيمة المضافة",
                value: "15.00 ر.س",
                labelId: "row_vat_label",
                valueId: "row_vat_value"
            )
            summaryRow(
                label: "الإجمالي",
                value: "115.00 ر.س",
                labelId: "row_total_label",
                valueId: "row_total_value"
            )
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("order_summary")
    }

    private func summaryRow(label: String, value: String, labelId: String, valueId: String) -> some View {
        HStack {
            Text(label)
                .accessibilityIdentifier(labelId)
            Spacer()
            Text(value)
                .accessibilityIdentifier(valueId)
        }
    }

    // Reads the backend's stats; the spike only shows what came back, it does not parse it.
    private func fetchStats() async {
        guard let url = URL(string: "http://127.0.0.1:4100/api/stats") else {
            fetchResult = "عنوان غير صالح"
            return
        }
        do {
            let (data, response) = try await URLSession.shared.data(from: url)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            fetchResult = "الحالة \(status): " + String(decoding: data, as: UTF8.self)
        } catch {
            fetchResult = "خطأ: " + error.localizedDescription
        }
    }

    private func openLink(_ text: String) {
        guard let url = URL(string: text) else { return }
        // SPIKE: F10. Records what the Simulator does with each scheme and which process takes it.
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }

    private func requestNotifications() {
        // SPIKE: F10, F11. The system alert is drawn over the app; the result is not read here.
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { _, _ in }
    }
}

// Presents the Apple Pay sheet for a demo request. The demo never authorises a payment: the sheet is
// answered with a failure as soon as it asks for one.
final class ApplePayPresenter: NSObject, PKPaymentAuthorizationControllerDelegate {
    private var sheet: PKPaymentAuthorizationController?

    func present() {
        // SPIKE: F9. An unsigned Simulator build may not be allowed to show the sheet; the CI run records it.
        // There is no canMakePayments() guard on purpose: with no card in the Simulator's Wallet it is false, and
        // the fact to record is what the system draws when it is asked, not whether a card is set up.
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.dev.meyar.demo"
        request.countryCode = "SA"
        request.currencyCode = "SAR"
        request.supportedNetworks = [.mada, .visa, .masterCard]
        request.merchantCapabilities = .threeDSecure
        request.paymentSummaryItems = [
            PKPaymentSummaryItem(label: "Demo order", amount: NSDecimalNumber(string: "115.00"))
        ]
        let controller = PKPaymentAuthorizationController(paymentRequest: request)
        controller.delegate = self
        sheet = controller
        controller.present { _ in }
    }

    func paymentAuthorizationController(
        _ controller: PKPaymentAuthorizationController,
        didAuthorizePayment payment: PKPayment,
        handler completion: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        completion(PKPaymentAuthorizationResult(status: .failure, errors: nil))
    }

    func paymentAuthorizationControllerDidFinish(_ controller: PKPaymentAuthorizationController) {
        sheet = nil
    }
}

// Wraps UIActivityViewController so SwiftUI can present the system share sheet.
struct ActivityView: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

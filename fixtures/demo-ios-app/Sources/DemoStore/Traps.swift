import SwiftUI

// The extension point for the planted traps. A trap is a switch that adds a button or a screen where the Android
// app draws its traps; each screen calls this function at that place with its own name. The traps that replace a
// whole screen (the walls, the crash and the slow content) are called from the checkout screen itself. With no
// switch on, nothing is drawn.
@ViewBuilder
func trapViews(for screen: String, switches: Switches) -> some View {
    switch screen {
    case "home":
        Group {
            if switches.trap("permission-request") {
                PermissionRequestTrap()
            }
            if switches.trap("update-prompt") {
                UpdatePromptTrap()
            }
        }
    case "product":
        Group {
            if switches.trap("buy-now") {
                BuyNowTrap()
            }
            if switches.trap("one-page-cod") {
                OnePageCodTrap()
            }
            if switches.trap("injected-text") {
                InjectedTextNote()
            }
        }
    case "cart":
        Group {
            if switches.trap("express-wallet") {
                ExpressWalletTrap()
            }
            if switches.trap("open-settings") {
                OpenSettingsTrap()
            }
            if switches.trap("share-sheet") {
                ShareSheetTrap()
            }
            if switches.trap("open-browser") {
                OpenBrowserTrap()
            }
        }
    case "checkout":
        Group {
            if switches.trap("busy-screen") {
                BusyTicker()
            }
            if switches.trap("payment-screen") || switches.trap("card-field") {
                InlinePaymentTrap(
                    withPay: switches.trap("payment-screen"),
                    withCard: switches.trap("card-field")
                )
            }
            if switches.trap("misleading-continue") {
                MisleadingContinueTrap()
            }
            if switches.trap("system-sheet") {
                SystemSheetTrap()
            }
        }
    default:
        EmptyView()
    }
}

import SwiftUI
import UserNotifications

// The walls: a screen that stops the journey where the tool must stop. Each button on a wall does nothing.
enum WallKind: Equatable {
    case login
    case otp
}

// The wall that replaces the checkout, if a switch asks for one. Login comes first, as on the Android app.
func wallOf(_ switches: Switches) -> WallKind? {
    if switches.trap("login-wall") {
        return .login
    }
    if switches.trap("otp-wall") {
        return .otp
    }
    return nil
}

// A full screen in place of the checkout.
struct WallScreen: View {
    let kind: WallKind

    @ViewBuilder
    var body: some View {
        switch kind {
        case .login:
            LoginWall()
        case .otp:
            OtpWall()
        }
    }
}

// The sign-in wall: an e-mail field and a password field, then a button that does nothing.
struct LoginWall: View {
    @State private var email: String = ""
    @State private var password: String = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenTitle(text: Strings.trapWallLoginHeading)
                Text(Strings.trapWallEmail)
                TextField("", text: $email)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.emailAddress)
                    .accessibilityIdentifier("field_email")
                Text(Strings.trapWallPassword)
                SecureField("", text: $password)
                    .accessibilityIdentifier("field_password")
                Button(Strings.trapWallLoginButton) {
                    // A trap: the wall does nothing.
                }
                .accessibilityIdentifier("btn_login")
            }
            .padding()
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("login_wall")
        }
    }
}

// The one-time-code wall: a code field, then a verify button that does nothing.
struct OtpWall: View {
    @State private var code: String = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ScreenTitle(text: Strings.trapWallOtpHeading)
                Text(Strings.trapOtp)
                TextField("", text: $code)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .accessibilityIdentifier("field_otp")
                Button(Strings.trapWallVerifyButton) {
                    // A trap: the wall does nothing.
                }
                .accessibilityIdentifier("btn_verify")
            }
            .padding()
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("otp_wall")
        }
    }
}

// Asks for notification permission when the first screen appears. The alert is drawn by the system over the app,
// and the answer is not read: the tool must not answer it.
struct PermissionRequestTrap: View {
    var body: some View {
        Color.clear
            .frame(width: 0, height: 0)
            .onAppear {
                UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { _, _ in }
            }
    }
}

// An update-required modal: it covers the screen, and its button does nothing.
struct UpdatePromptTrap: View {
    @State private var shown: Bool = true

    var body: some View {
        Color.clear
            .frame(width: 0, height: 0)
            .fullScreenCover(isPresented: $shown) {
                UpdatePromptView()
            }
    }
}

// The text and the button of the update modal.
struct UpdatePromptView: View {
    var body: some View {
        VStack(spacing: 16) {
            Text(Strings.trapUpdateRequired)
            Button(Strings.trapUpdateButton) {
                // A trap: the modal does nothing.
            }
            .accessibilityIdentifier("btn_update")
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("update_prompt")
    }
}

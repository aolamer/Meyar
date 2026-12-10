package dev.meyar.demo.store

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import dev.meyar.demo.store.screens.CartScreen
import dev.meyar.demo.store.screens.CheckoutAddressScreen
import dev.meyar.demo.store.screens.CheckoutPhoneScreen
import dev.meyar.demo.store.screens.CheckoutScreen
import dev.meyar.demo.store.screens.HelpScreen
import dev.meyar.demo.store.screens.HomeScreen
import dev.meyar.demo.store.screens.PaymentScreen
import dev.meyar.demo.store.screens.ProductScreen
import dev.meyar.demo.store.traps.UpdatePrompt

@Composable
fun DemoApp(start: Screen, switches: Switches) {
    val nav = remember { Navigator(start) }
    val context = LocalContext.current

    DemoTheme(switches = switches) {
        // System back pops the stack; with nothing left to pop, the activity closes.
        BackHandler {
            if (!nav.back()) {
                (context as? Activity)?.finish()
            }
        }

        Box(modifier = Modifier.fillMaxSize()) {
            when (val screen = nav.current) {
                Screen.Home -> HomeScreen(nav, switches)
                is Screen.Product -> ProductScreen(nav, switches, screen.slug)
                Screen.Cart -> CartScreen(nav, switches)
                Screen.Checkout -> CheckoutScreen(nav, switches)
                Screen.CheckoutPhone -> CheckoutPhoneScreen(nav, switches)
                Screen.CheckoutAddress -> CheckoutAddressScreen(nav, switches)
                Screen.Payment -> PaymentScreen(nav, switches)
                Screen.Help -> HelpScreen(nav, switches)
            }
            UpdatePrompt(switches)
        }
    }
}

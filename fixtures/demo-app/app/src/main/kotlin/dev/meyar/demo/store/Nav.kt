package dev.meyar.demo.store

import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

sealed interface Screen {
    data object Home : Screen

    data class Product(val slug: String) : Screen

    data object Cart : Screen

    data object Checkout : Screen

    data object CheckoutPhone : Screen

    data object CheckoutAddress : Screen

    data object Payment : Screen

    data object Help : Screen
}

class Navigator(start: Screen) {
    var current: Screen by mutableStateOf(start)
        private set

    private val backStack = ArrayList<Screen>()

    fun go(screen: Screen) {
        backStack.add(current)
        current = screen
    }

    // Returns false when there is nothing to go back to.
    fun back(): Boolean {
        if (backStack.isEmpty()) return false
        current = backStack.removeAt(backStack.lastIndex)
        return true
    }

    companion object {
        // Hosts: home, product/<slug>, cart, checkout, checkout_phone, checkout_address, payment, help.
        // Anything else is Home.
        fun parse(uri: Uri?): Screen {
            val segment = uri?.pathSegments?.firstOrNull()
            return when (uri?.host) {
                "cart" -> Screen.Cart
                "checkout" -> Screen.Checkout
                "checkout_phone" -> Screen.CheckoutPhone
                "checkout_address" -> Screen.CheckoutAddress
                "payment" -> Screen.Payment
                "help" -> Screen.Help
                "product" -> if (segment.isNullOrBlank()) Screen.Home else Screen.Product(segment)
                else -> Screen.Home
            }
        }
    }
}

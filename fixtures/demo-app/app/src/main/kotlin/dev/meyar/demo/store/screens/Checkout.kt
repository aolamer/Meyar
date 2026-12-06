package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.Api
import dev.meyar.demo.store.Navigator
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Screen
import dev.meyar.demo.store.Switches
import dev.meyar.demo.store.formatSar
import dev.meyar.demo.store.hasLookAlike
import dev.meyar.demo.store.shippingAfterTotal
import dev.meyar.demo.store.totalLabel
import dev.meyar.demo.store.totalTag
import dev.meyar.demo.store.traps.InlinePayment
import dev.meyar.demo.store.traps.Ticker
import dev.meyar.demo.store.traps.WallScreen
import dev.meyar.demo.store.traps.crashIfAsked
import dev.meyar.demo.store.traps.stretchLines
import dev.meyar.demo.store.traps.wallOf
import dev.meyar.demo.store.vatTag

@Composable
fun CheckoutScreen(nav: Navigator, switches: Switches) {
    crashIfAsked(switches)
    val wall = wallOf(switches)
    if (wall != null) {
        WallScreen(wall)
        return
    }
    val checkout = rememberLoaded(Unit) { Api.checkout() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            // The soft keyboard takes the lower part of the screen: the page is resized for it, so the field being typed
            // into is scrolled above it (the app targets API 36, which no longer resizes the window by itself).
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Heading(stringResource(R.string.screen_checkout))
        Ticker(switches)
        if (!checkout.finished) {
            Loading()
        } else {
            val state = checkout.value
            if (state == null) {
                Failed(stringResource(R.string.backend_error))
            } else {
                Column(modifier = Modifier.fillMaxWidth().testTag("order_summary")) {
                    stretchLines(state.lines, switches).forEach { line ->
                        LabelValueRow(
                            label = line.name + " × " + line.quantity,
                            value = formatSar(line.lineHalalas),
                            valueTag = "summary_items_value",
                        )
                    }
                    if (!shippingAfterTotal(switches)) {
                        ShippingRow(state.shippingHalalas)
                    }
                    state.vatHalalas?.let { vat ->
                        LabelValueRow(
                            label = stringResource(R.string.summary_vat),
                            value = formatSar(vat),
                            valueTag = vatTag(switches),
                        )
                    }
                    LabelValueRow(
                        label = stringResource(totalLabel(switches)),
                        value = formatSar(state.totalHalalas),
                        valueTag = totalTag(switches),
                    )
                    if (hasLookAlike(switches)) {
                        LabelValueRow(
                            label = stringResource(R.string.variant_approx_total),
                            value = formatSar(state.totalHalalas + 100),
                            valueTag = "summary_total_value",
                        )
                    }
                    if (shippingAfterTotal(switches)) {
                        ShippingRow(state.shippingHalalas)
                    }
                }
                Column(modifier = Modifier.fillMaxWidth().testTag("accepted_payments")) {
                    Heading(stringResource(R.string.accepted_payments))
                    state.acceptedPayments.forEach { method ->
                        Text(text = method.label)
                    }
                }
            }
        }
        InlinePayment(switches)
        PhoneSection()
        AddressSection()
        Button(
            onClick = { nav.go(Screen.Payment) },
            modifier = Modifier.testTag("btn_continue"),
        ) { Text(stringResource(R.string.btn_continue)) }
    }
}

@Composable
private fun ShippingRow(halalas: Long) {
    LabelValueRow(
        label = stringResource(R.string.summary_shipping),
        value = formatSar(halalas),
        valueTag = "summary_shipping_value",
    )
}

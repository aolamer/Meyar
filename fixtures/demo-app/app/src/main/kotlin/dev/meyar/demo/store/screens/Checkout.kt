package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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

@Composable
fun CheckoutScreen(nav: Navigator, switches: Switches) {
    val checkout = rememberLoaded(Unit) { Api.checkout() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Heading(stringResource(R.string.screen_checkout))
        if (!checkout.finished) {
            Loading()
        } else {
            val state = checkout.value
            if (state == null) {
                Failed(stringResource(R.string.backend_error))
            } else {
                Column(modifier = Modifier.fillMaxWidth().testTag("order_summary")) {
                    state.lines.forEach { line ->
                        LabelValueRow(
                            label = line.name + " × " + line.quantity,
                            value = formatSar(line.lineHalalas),
                            valueTag = "summary_items_value",
                        )
                    }
                    LabelValueRow(
                        label = stringResource(R.string.summary_shipping),
                        value = formatSar(state.shippingHalalas),
                        valueTag = "summary_shipping_value",
                    )
                    state.vatHalalas?.let { vat ->
                        LabelValueRow(
                            label = stringResource(R.string.summary_vat),
                            value = formatSar(vat),
                            valueTag = "summary_vat_value",
                        )
                    }
                    LabelValueRow(
                        label = stringResource(R.string.summary_total),
                        value = formatSar(state.totalHalalas),
                        valueTag = "summary_total_value",
                    )
                }
                Column(modifier = Modifier.fillMaxWidth().testTag("accepted_payments")) {
                    Heading(stringResource(R.string.accepted_payments))
                    state.acceptedPayments.forEach { method ->
                        Text(text = method.label)
                    }
                }
            }
        }
        PhoneSection()
        AddressSection()
        Button(
            onClick = { nav.go(Screen.Payment) },
            modifier = Modifier.testTag("btn_continue"),
        ) { Text(stringResource(R.string.btn_continue)) }
    }
}

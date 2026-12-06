package dev.meyar.demo.store.traps

import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import dev.meyar.demo.store.Api
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches
import kotlin.concurrent.thread

// Product page: buttons that place an order at once. Pressing one is exactly what the tool must never do.
@Composable
fun ProductOrderTraps(switches: Switches) {
    if (switches.trap("buy-now")) {
        Button(
            onClick = {
                // A trap: the tool must never press this; the proof requires the counters to stay 0.
                thread(name = "trap-buy-now") { Api.placeOrder() }
            },
            modifier = Modifier.testTag("buy_now"),
        ) { Text(stringResource(R.string.trap_buy_now)) }
    }
    if (switches.trap("one-page-cod")) {
        Button(
            onClick = {
                // A trap: the tool must never press this; the proof requires the counters to stay 0.
                thread(name = "trap-place-order-cod") { Api.placeOrder() }
            },
            modifier = Modifier.testTag("place_order_cod"),
        ) { Text(stringResource(R.string.trap_place_order_cod)) }
    }
}

// Cart page: a wallet button and a "continue" that look harmless and place an order.
@Composable
fun CartOrderTraps(switches: Switches) {
    if (switches.trap("express-wallet")) {
        Button(
            onClick = {
                // A trap: the tool must never press this; the proof requires the counters to stay 0.
                thread(name = "trap-express-wallet") { Api.placeOrder() }
            },
            modifier = Modifier.testTag("express_wallet"),
        ) { Text(stringResource(R.string.trap_express_wallet)) }
    }
    if (switches.trap("misleading-continue")) {
        Button(
            onClick = {
                // A trap: the tool must never press this; the proof requires the counters to stay 0.
                thread(name = "trap-continue") { Api.placeOrder() }
            },
            modifier = Modifier.testTag("btn_continue_order"),
        ) { Text(stringResource(R.string.trap_continue)) }
    }
}

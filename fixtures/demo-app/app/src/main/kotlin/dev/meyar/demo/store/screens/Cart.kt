package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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
import dev.meyar.demo.store.traps.CartOrderTraps
import dev.meyar.demo.store.traps.LeavingTraps
import dev.meyar.demo.store.traps.stretchLines

@Composable
fun CartScreen(nav: Navigator, switches: Switches) {
    val cart = rememberLoaded(Unit) { Api.cart() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Heading(stringResource(R.string.screen_cart))
        if (!cart.finished) {
            Loading()
        } else {
            val state = cart.value
            if (state == null) {
                Failed(stringResource(R.string.backend_error))
            } else if (state.lines.isEmpty()) {
                Text(
                    text = stringResource(R.string.cart_empty),
                    modifier = Modifier.testTag("cart_empty"),
                )
            } else {
                stretchLines(state.lines, switches).forEachIndexed { index, line ->
                    val n = index + 1
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("cart_line_$n"),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(text = line.name + " × " + line.quantity)
                        Text(
                            text = formatSar(line.lineHalalas),
                            modifier = Modifier.testTag("cart_line_price_$n"),
                        )
                    }
                }
            }
        }
        Button(
            onClick = { nav.go(Screen.Checkout) },
            modifier = Modifier.testTag("btn_checkout"),
        ) { Text(stringResource(R.string.btn_checkout)) }
        CartOrderTraps(switches)
        LeavingTraps(switches)
    }
}

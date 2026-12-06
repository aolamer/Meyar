package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.Navigator
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches

@Composable
fun CheckoutAddressScreen(nav: Navigator, switches: Switches) {
    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Text(
            text = stringResource(R.string.screen_checkout_address),
            modifier = Modifier.testTag("screen_checkout_address"),
        )
    }
}

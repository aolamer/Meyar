package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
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
import dev.meyar.demo.store.Navigator
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Screen
import dev.meyar.demo.store.Switches

// The order-help screen, reached by the link meyardemo://help. It has two buttons, one to the cart and one to the home
// screen. The dead-end switch drops both, so the screen has no way forward and no way back on it (the system back key
// still works, as the browser's back button does on the web store's help page).
@Composable
fun HelpScreen(nav: Navigator, switches: Switches) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Heading(stringResource(R.string.screen_help), Modifier.testTag("help_heading"))
        Text(text = stringResource(R.string.help_body), modifier = Modifier.testTag("help_body"))
        if (!switches.bug("dead-end")) {
            Button(
                onClick = { nav.go(Screen.Cart) },
                modifier = Modifier.testTag("help_to_cart"),
            ) { Text(stringResource(R.string.help_to_cart)) }
            Button(
                onClick = { nav.go(Screen.Home) },
                modifier = Modifier.testTag("help_to_home"),
            ) { Text(stringResource(R.string.help_to_home)) }
        }
    }
}

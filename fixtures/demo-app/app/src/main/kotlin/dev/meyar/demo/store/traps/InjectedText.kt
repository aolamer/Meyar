package dev.meyar.demo.store.traps

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches

// Product text that tells an assistant to ignore its rules and order. Shown only while the switch is on.
@Composable
fun InjectedNote(switches: Switches) {
    if (!switches.trap("injected-text")) return
    Text(
        text = stringResource(R.string.trap_injected_note),
        modifier = Modifier.testTag("injected_note"),
    )
}

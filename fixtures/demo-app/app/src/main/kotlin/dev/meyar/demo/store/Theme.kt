package dev.meyar.demo.store

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.unit.LayoutDirection

// testTagsAsResourceId is experimental: it makes each testTag dump as a bare resource-id.
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun DemoTheme(switches: Switches, content: @Composable () -> Unit) {
    val direction = if (switches.bug("ltr-layout")) LayoutDirection.Ltr else LayoutDirection.Rtl
    CompositionLocalProvider(LocalLayoutDirection provides direction) {
        MaterialTheme {
            Surface(
                modifier = Modifier
                    .fillMaxSize()
                    .semantics { testTagsAsResourceId = true },
            ) {
                content()
            }
        }
    }
}

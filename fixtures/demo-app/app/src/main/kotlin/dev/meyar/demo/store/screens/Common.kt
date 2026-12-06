package dev.meyar.demo.store.screens

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.R
import kotlin.concurrent.thread

// Runs on the main thread: state written from a background thread is posted here first.
fun runOnMain(block: () -> Unit) {
    Handler(Looper.getMainLooper()).post { block() }
}

// The result of one background load. Read `finished` first; `value` is null when the load failed.
class Loaded<T> {
    var finished by mutableStateOf(false)
        private set

    var value by mutableStateOf<T?>(null)
        private set

    fun finish(result: T?) {
        value = result
        finished = true
    }
}

// Loads once per key on a background thread (no coroutines). A new key starts a new load.
@Composable
fun <T> rememberLoaded(key: Any?, loader: () -> T?): Loaded<T> =
    remember(key) {
        val loaded = Loaded<T>()
        thread(name = "demo-load") {
            val result = loader()
            runOnMain { loaded.finish(result) }
        }
        loaded
    }

@Composable
fun Heading(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.headlineSmall,
        modifier = modifier.padding(bottom = 8.dp),
    )
}

// A label Text first, then a value Text: they sit at opposite ends, and the value carries the tag.
@Composable
fun LabelValueRow(label: String, value: String, valueTag: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(text = label)
        Text(text = value, modifier = Modifier.testTag(valueTag))
    }
}

@Composable
fun Loading() {
    Text(
        text = stringResource(R.string.loading),
        modifier = Modifier.testTag("loading_screen"),
    )
}

@Composable
fun Failed(text: String) {
    Text(text = text, modifier = Modifier.testTag("error_screen"))
}

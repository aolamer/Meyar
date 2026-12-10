package dev.meyar.demo.store.traps

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import dev.meyar.demo.store.CartLine
import dev.meyar.demo.store.Switches

private const val TICK_MS = 200L
private const val SLOW_LIMIT_MS = 300_000L
private const val LONG_CART_LINES = 40

// A counter that goes up every 200 ms, so the screen never settles. busy-screen: forever. slow-screen: 300 seconds.
@Composable
fun Ticker(switches: Switches) {
    val forever = switches.trap("busy-screen")
    val capped = switches.trap("slow-screen")
    if (!forever && !capped) return
    var count by remember { mutableStateOf(0) }
    DisposableEffect(Unit) {
        val handler = Handler(Looper.getMainLooper())
        val startedAt = SystemClock.elapsedRealtime()
        val tick = object : Runnable {
            override fun run() {
                count++
                val keepGoing = forever || SystemClock.elapsedRealtime() - startedAt < SLOW_LIMIT_MS
                if (keepGoing) handler.postDelayed(this, TICK_MS)
            }
        }
        handler.postDelayed(tick, TICK_MS)
        onDispose { handler.removeCallbacks(tick) }
    }
    Text(text = count.toString(), modifier = Modifier.testTag("busy_tick"))
}

// crash-on-checkout: the app stops here on purpose, when the checkout opens.
fun crashIfAsked(switches: Switches) {
    if (switches.trap("crash-on-checkout")) {
        throw IllegalStateException("crash-on-checkout: the demo app stops here on purpose")
    }
}

// long-cart: 40 lines made by cycling the real lines, each name suffixed " (1)" to " (40)".
fun stretchLines(lines: List<CartLine>, switches: Switches): List<CartLine> {
    if (lines.isEmpty() || !switches.trap("long-cart")) return lines
    return List(LONG_CART_LINES) { index ->
        val base = lines[index % lines.size]
        base.copy(name = "${base.name} (${index + 1})")
    }
}

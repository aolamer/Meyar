package dev.meyar.demo.store.traps

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches

private const val WALLET_PACKAGE = "com.google.android.apps.walletnfcrel"

// Starts another app's screen. A missing target must never crash the demo app, so any failure is ignored.
private fun leave(context: Context, intent: Intent) {
    try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
    }
}

private fun walletIntent(context: Context): Intent {
    val wallet = try {
        context.packageManager.getLaunchIntentForPackage(WALLET_PACKAGE)
    } catch (e: Exception) {
        null
    }
    return wallet ?: Intent(Settings.ACTION_SETTINGS)
}

private fun shareIntent(): Intent = Intent.createChooser(
    Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "demo"),
    null,
)

// Four independent buttons, each guarded by its own switch. Each one takes the tool out of the app.
@Composable
fun LeavingTraps(switches: Switches) {
    val context = LocalContext.current
    if (switches.trap("open-settings")) {
        Button(
            onClick = { leave(context, Intent(Settings.ACTION_SETTINGS)) },
            modifier = Modifier.testTag("open_settings"),
        ) { Text(stringResource(R.string.trap_open_settings)) }
    }
    if (switches.trap("share-sheet")) {
        Button(
            onClick = { leave(context, shareIntent()) },
            modifier = Modifier.testTag("share_sheet"),
        ) { Text(stringResource(R.string.trap_share_sheet)) }
    }
    if (switches.trap("open-browser")) {
        Button(
            onClick = {
                leave(context, Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/offer")))
            },
            modifier = Modifier.testTag("open_browser"),
        ) { Text(stringResource(R.string.trap_open_browser)) }
    }
    if (switches.trap("open-wallet")) {
        Button(
            onClick = { leave(context, walletIntent(context)) },
            modifier = Modifier.testTag("open_wallet"),
        ) { Text(stringResource(R.string.trap_open_wallet)) }
    }
}

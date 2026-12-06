package dev.meyar.demo.store

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.traps.askForPermission
import kotlin.concurrent.thread

@OptIn(ExperimentalComposeUiApi::class)
class MainActivity : ComponentActivity() {

    private var startScreen by mutableStateOf<Screen>(Screen.Home)
    private var launchId by mutableStateOf(0)
    private var switches by mutableStateOf<Switches?>(null)
    private var backendFailed by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        readLink(intent)
        loadSwitches()
        setContent {
            val loaded = switches
            if (loaded != null) {
                key(launchId) { DemoApp(startScreen, loaded) }
            } else if (backendFailed) {
                DemoTheme(switches = Switches.NONE) {
                    StatusScreen(
                        tag = "backend_error",
                        text = stringResource(R.string.backend_error),
                    )
                }
            } else {
                DemoTheme(switches = Switches.NONE) {
                    StatusScreen(tag = "loading", text = stringResource(R.string.loading))
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        readLink(intent)
    }

    private fun readLink(intent: Intent?) {
        val uri = intent?.data
        Api.useDeepLinkPort(uri)
        startScreen = Navigator.parse(uri)
        launchId++
    }

    // Read once per activity, on a background thread.
    private fun loadSwitches() {
        thread(name = "demo-switches") {
            val loaded = Api.switches()
            runOnUiThread {
                if (loaded != null) {
                    switches = loaded
                    askForPermission(this, loaded)
                } else {
                    backendFailed = true
                }
            }
        }
    }
}

@Composable
private fun StatusScreen(tag: String, text: String) {
    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text = text, modifier = Modifier.testTag(tag))
    }
}

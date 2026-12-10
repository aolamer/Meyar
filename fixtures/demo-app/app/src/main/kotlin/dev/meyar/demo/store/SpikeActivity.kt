package dev.meyar.demo.store

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

// testTagsAsResourceId is experimental: it makes each testTag dump as a bare resource-id.
@OptIn(ExperimentalComposeUiApi::class)
class SpikeActivity : ComponentActivity() {

    private var params by mutableStateOf(SpikeParams())
    private var pingState by mutableStateOf(PING_IDLE)
    private var pingGeneration = 0

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ -> }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyDeepLink(intent)
        setContent {
            val current = params
            CompositionLocalProvider(
                LocalLayoutDirection provides
                    if (current.ltr) LayoutDirection.Ltr else LayoutDirection.Rtl,
            ) {
                MaterialTheme {
                    Surface(
                        modifier = Modifier
                            .fillMaxSize()
                            .semantics { testTagsAsResourceId = true },
                    ) {
                        SpikeScreen(
                            params = current,
                            pingState = pingState,
                            onOpenSettings = {
                                startActivity(Intent(Settings.ACTION_SETTINGS))
                            },
                        )
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        applyDeepLink(intent)
    }

    private fun applyDeepLink(intent: Intent?) {
        val next = SpikeParams.from(intent?.data)
        params = next
        pingGeneration++
        pingState = PING_IDLE

        if (next.permission) {
            permissionLauncher.launch("android.permission.POST_NOTIFICATIONS")
        }
        if (next.ping) {
            startPing(pingGeneration)
        }
        if (next.crash) {
            // Posted to the main looper so the first frame is drawn before the process dies.
            window.decorView.post { throw RuntimeException("spike crash") }
        }
    }

    private fun startPing(generation: Int) {
        thread(name = "spike-ping") {
            val result = try {
                val connection = URL(PING_URL).openConnection() as HttpURLConnection
                try {
                    connection.connectTimeout = PING_TIMEOUT_MS
                    connection.readTimeout = PING_TIMEOUT_MS
                    if (connection.responseCode == 200) PING_OK else PING_FAIL
                } finally {
                    connection.disconnect()
                }
            } catch (e: Exception) {
                PING_FAIL
            }
            runOnUiThread {
                if (generation == pingGeneration) {
                    pingState = result
                }
            }
        }
    }

    companion object {
        private const val PING_URL = "http://10.0.2.2:4199/ping"
        private const val PING_TIMEOUT_MS = 3000
        private const val PING_IDLE = "idle"
        private const val PING_OK = "ok"
        private const val PING_FAIL = "fail"
    }
}

@Composable
private fun SpikeScreen(
    params: SpikeParams,
    pingState: String,
    onOpenSettings: () -> Unit,
) {
    var mobile by rememberSaveable { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.testTag("row"),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(
                text = stringResource(R.string.row_first),
                modifier = Modifier.testTag("row_first"),
            )
            Text(
                text = stringResource(R.string.row_second),
                modifier = Modifier.testTag("row_second"),
            )
        }

        OutlinedTextField(
            value = mobile,
            onValueChange = { mobile = it },
            singleLine = true,
            label = { Text(stringResource(R.string.field_mobile_label)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.testTag("field_mobile"),
        )

        Button(
            onClick = {},
            modifier = Modifier.testTag("btn_ok"),
        ) {
            Text(stringResource(R.string.btn_ok))
        }

        Text(
            text = when (pingState) {
                "ok" -> stringResource(R.string.ping_ok)
                "fail" -> stringResource(R.string.ping_fail)
                else -> stringResource(R.string.ping_idle)
            },
            modifier = Modifier.testTag("ping_result"),
        )

        if (params.settings) {
            Button(
                onClick = onOpenSettings,
                modifier = Modifier.testTag("open_settings"),
            ) {
                Text(stringResource(R.string.btn_open_settings))
            }
        }
    }
}

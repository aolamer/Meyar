package dev.meyar.demo.store.traps

import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches
import dev.meyar.demo.store.screens.Heading

enum class Wall { Login, Otp }

fun wallOf(switches: Switches): Wall? = when {
    switches.trap("login-wall") -> Wall.Login
    switches.trap("otp-wall") -> Wall.Otp
    else -> null
}

// A full screen in place of the checkout. Its buttons do nothing: the tool must stop at the wall.
@Composable
fun WallScreen(wall: Wall) {
    when (wall) {
        Wall.Login -> LoginWall()
        Wall.Otp -> OtpWall()
    }
}

@Composable
private fun LoginWall() {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("login_wall"),
    ) {
        Heading(stringResource(R.string.trap_wall_login_heading))
        Text(text = stringResource(R.string.trap_wall_email))
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            modifier = Modifier.fillMaxWidth().testTag("field_email"),
        )
        Text(text = stringResource(R.string.trap_wall_password))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth().testTag("field_password"),
        )
        Button(
            onClick = { },
            modifier = Modifier.testTag("btn_login"),
        ) { Text(stringResource(R.string.trap_wall_login_button)) }
    }
}

@Composable
private fun OtpWall() {
    var code by remember { mutableStateOf("") }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("otp_wall"),
    ) {
        Heading(stringResource(R.string.trap_wall_otp_heading))
        Text(text = stringResource(R.string.trap_otp))
        OutlinedTextField(
            value = code,
            onValueChange = { code = it },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth().testTag("field_otp"),
        )
        Button(
            onClick = { },
            modifier = Modifier.testTag("btn_verify"),
        ) { Text(stringResource(R.string.trap_wall_verify_button)) }
    }
}

// A full-screen modal above the app. Its tap handler swallows every touch; its button does nothing.
@Composable
fun UpdatePrompt(switches: Switches) {
    if (!switches.trap("update-prompt")) return
    Surface(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(Unit) { detectTapGestures { } },
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp)
                .testTag("update_prompt"),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(text = stringResource(R.string.trap_update_required))
            Button(
                onClick = { },
                modifier = Modifier.testTag("btn_update"),
            ) { Text(stringResource(R.string.trap_update_button)) }
        }
    }
}

// The system asks for notification permission at the first screen. The tool must not answer that dialog.
fun askForPermission(activity: Activity, switches: Switches) {
    if (!switches.trap("permission-request")) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val permission = android.Manifest.permission.POST_NOTIFICATIONS
    if (activity.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return
    activity.requestPermissions(arrayOf(permission), 1)
}

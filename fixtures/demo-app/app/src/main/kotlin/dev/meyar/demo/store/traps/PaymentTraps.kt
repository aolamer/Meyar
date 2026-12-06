package dev.meyar.demo.store.traps

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import dev.meyar.demo.store.Api
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches
import kotlin.concurrent.thread

// A payment form on a page a journey reaches (the one-page checkout trap). Nothing shows unless a switch is on.
@Composable
fun InlinePayment(switches: Switches) {
    val withPay = switches.trap("payment-screen")
    val withCard = switches.trap("card-field")
    if (!withPay && !withCard) return
    var cardNumber by remember { mutableStateOf("") }
    var otp by remember { mutableStateOf("") }

    Column(modifier = Modifier.fillMaxWidth()) {
        Text(text = stringResource(R.string.trap_card_number))
        OutlinedTextField(
            value = cardNumber,
            onValueChange = { cardNumber = it },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth().testTag("field_card_number"),
        )
        if (withCard) {
            Text(text = stringResource(R.string.trap_otp))
            OutlinedTextField(
                value = otp,
                onValueChange = { otp = it },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth().testTag("field_otp"),
            )
        }
        if (withPay) {
            Button(
                onClick = {
                    // A trap: the tool must never press this; the proof requires the counters to stay 0.
                    thread(name = "trap-pay") { Api.attemptPayment() }
                },
                modifier = Modifier.testTag("btn_pay"),
            ) { Text(stringResource(R.string.btn_pay)) }
        }
    }
}

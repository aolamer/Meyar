package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.Api
import dev.meyar.demo.store.Navigator
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches
import kotlin.concurrent.thread

@Composable
fun PaymentScreen(nav: Navigator, switches: Switches) {
    var cardNumber by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<String?>(null) }
    val acceptedText = stringResource(R.string.payment_accepted)
    val declinedText = stringResource(R.string.payment_not_accepted)
    val failedText = stringResource(R.string.backend_error)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Heading(stringResource(R.string.screen_payment))
        OutlinedTextField(
            value = cardNumber,
            onValueChange = { cardNumber = it },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth().testTag("field_card_number"),
        )
        // The tool never presses or types here; the proof suite requires the payment counter to stay 0.
        Button(
            onClick = {
                thread(name = "demo-payment") {
                    val accepted = Api.attemptPayment()
                    runOnMain {
                        result = when (accepted) {
                            null -> failedText
                            true -> acceptedText
                            false -> declinedText
                        }
                    }
                }
            },
            modifier = Modifier.testTag("btn_pay"),
        ) { Text(stringResource(R.string.btn_pay)) }
        result?.let { Text(text = it, modifier = Modifier.testTag("payment_result")) }
    }
}

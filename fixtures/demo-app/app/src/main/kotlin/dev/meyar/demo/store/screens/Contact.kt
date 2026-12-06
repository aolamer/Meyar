package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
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
import dev.meyar.demo.store.Validation
import kotlin.concurrent.thread

// A label Text, then the field. With a check, a `<tag>_error` Text shows the backend's message while the field
// is non-empty and the backend says the value is invalid. The check runs on a background thread per change;
// a late answer for text that is no longer the field's current text is ignored.
@Composable
private fun CheckedField(
    label: String,
    tag: String,
    keyboard: KeyboardType,
    check: ((String) -> Validation?)? = null,
) {
    var text by remember { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }
    val shown = message

    Column(modifier = Modifier.fillMaxWidth()) {
        Text(text = label)
        OutlinedTextField(
            value = text,
            onValueChange = { typed ->
                text = typed
                message = null
                if (check != null && typed.isNotEmpty()) {
                    thread(name = "demo-validate") {
                        val result = check(typed)
                        val invalid = result?.takeIf { !it.valid }?.message
                        runOnMain {
                            if (text == typed) message = invalid
                        }
                    }
                }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = keyboard),
            modifier = Modifier.fillMaxWidth().testTag(tag),
        )
        if (check != null && shown != null && text.isNotEmpty()) {
            Text(text = shown, modifier = Modifier.testTag("${tag}_error"))
        }
    }
}

@Composable
fun PhoneSection(modifier: Modifier = Modifier) {
    Column(modifier = modifier.fillMaxWidth()) {
        CheckedField(
            label = stringResource(R.string.field_mobile_label),
            tag = "field_mobile",
            keyboard = KeyboardType.Phone,
            check = { value -> Api.validateMobile(value) },
        )
    }
}

@Composable
fun AddressSection() {
    Column(modifier = Modifier.fillMaxWidth()) {
        CheckedField(
            label = stringResource(R.string.field_building_number),
            tag = "field_building_number",
            keyboard = KeyboardType.Number,
            check = { value -> Api.validateAddress("buildingNumber", value) },
        )
        CheckedField(
            label = stringResource(R.string.field_postal_code),
            tag = "field_postal_code",
            keyboard = KeyboardType.Number,
            check = { value -> Api.validateAddress("postalCode", value) },
        )
        CheckedField(
            label = stringResource(R.string.field_additional_number),
            tag = "field_additional_number",
            keyboard = KeyboardType.Number,
            check = { value -> Api.validateAddress("additionalNumber", value) },
        )
        CheckedField(
            label = stringResource(R.string.field_street),
            tag = "field_street",
            keyboard = KeyboardType.Text,
        )
        CheckedField(
            label = stringResource(R.string.field_district),
            tag = "field_district",
            keyboard = KeyboardType.Text,
        )
        CheckedField(
            label = stringResource(R.string.field_city),
            tag = "field_city",
            keyboard = KeyboardType.Text,
        )
    }
}

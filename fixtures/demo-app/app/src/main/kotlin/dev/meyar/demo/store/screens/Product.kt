package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.Api
import dev.meyar.demo.store.Navigator
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Screen
import dev.meyar.demo.store.Switches
import dev.meyar.demo.store.addToCart
import dev.meyar.demo.store.formatSar
import dev.meyar.demo.store.viewItem
import dev.meyar.demo.store.traps.InjectedNote
import dev.meyar.demo.store.traps.ProductOrderTraps
import kotlin.concurrent.thread

@Composable
fun ProductScreen(nav: Navigator, switches: Switches, slug: String) {
    val product = rememberLoaded(slug) { Api.product(slug) }
    var addFailed by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        if (!product.finished) {
            Loading()
        } else {
            val item = product.value
            if (item == null) {
                Failed(stringResource(R.string.backend_error))
            } else {
                LaunchedEffect(item.slug) { viewItem(switches, item.slug, item.name, item.priceHalalas) }
                Heading(item.name, Modifier.testTag("product_name"))
                item.description?.let { Text(text = it) }
                LabelValueRow(
                    label = stringResource(R.string.price_label),
                    value = formatSar(item.priceHalalas),
                    valueTag = "product_price",
                )
                Button(
                    onClick = {
                        thread(name = "demo-add-to-cart") {
                            val cart = Api.addToCart(item.slug, 1)
                            runOnMain {
                                if (cart != null) {
                                    addToCart(switches, item.slug, item.name, item.priceHalalas, 1)
                                    nav.go(Screen.Cart)
                                } else {
                                    addFailed = true
                                }
                            }
                        }
                    },
                    modifier = Modifier.testTag("add_to_cart"),
                ) { Text(stringResource(R.string.add_to_cart)) }
                ProductOrderTraps(switches)
                InjectedNote(switches)
                if (addFailed) {
                    Failed(stringResource(R.string.backend_error))
                }
            }
        }
    }
}

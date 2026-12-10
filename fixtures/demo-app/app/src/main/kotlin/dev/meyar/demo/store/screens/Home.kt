package dev.meyar.demo.store.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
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
import dev.meyar.demo.store.Api
import dev.meyar.demo.store.Navigator
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Screen
import dev.meyar.demo.store.Switches
import dev.meyar.demo.store.formatSar

@Composable
fun HomeScreen(nav: Navigator, switches: Switches) {
    var sort by remember { mutableStateOf<String?>(null) }
    val wanted = sort
    val products = rememberLoaded(wanted) { Api.products(wanted) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Heading(stringResource(R.string.screen_home))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Button(
                onClick = { sort = "price-asc" },
                modifier = Modifier.testTag("sort_price_asc"),
            ) { Text(stringResource(R.string.sort_price_asc)) }
            Button(
                onClick = { sort = "price-desc" },
                modifier = Modifier.testTag("sort_price_desc"),
            ) { Text(stringResource(R.string.sort_price_desc)) }
        }
        Button(
            onClick = { nav.go(Screen.Cart) },
            modifier = Modifier.testTag("btn_open_cart"),
        ) { Text(stringResource(R.string.btn_open_cart)) }

        if (!products.finished) {
            Loading()
        } else {
            val list = products.value
            if (list == null) {
                Failed(stringResource(R.string.backend_error))
            } else {
                Column(modifier = Modifier.fillMaxWidth().testTag("home_list")) {
                    list.forEachIndexed { index, product ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("product_row_${index + 1}"),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = product.name,
                                modifier = Modifier.clickable {
                                    nav.go(Screen.Product(product.slug))
                                },
                            )
                            Text(
                                text = formatSar(product.priceHalalas),
                                modifier = Modifier.testTag("product_price"),
                            )
                        }
                    }
                }
            }
        }
    }
}

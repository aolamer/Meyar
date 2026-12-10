package dev.meyar.demo.store.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.meyar.demo.store.R
import dev.meyar.demo.store.Switches
import dev.meyar.demo.store.formatSar

// The planted visual problems of spec 004 (contracts/demo-and-proof.md section 1). Each one is a runtime switch of the
// one APK, served by the demo backend like the others; with every switch off, each function draws exactly what the
// screen drew before the switches existed. No rule reads these: they are what a person (or an advisory model) sees.

// One line of the cart: the name with its quantity at one end, the price at the other.
//   overlap:      the price is drawn on the same spot as the name, so the two texts sit on top of each other.
//   narrow-break: the two columns are stacked in a box one line high, so the price spills into the next row.
@Composable
fun CartLine(n: Int, name: String, priceHalalas: Long, switches: Switches) {
    val box = Modifier.fillMaxWidth().testTag("cart_line_$n")
    val priceTag = Modifier.testTag("cart_line_price_$n")
    val price = formatSar(priceHalalas)
    if (switches.bug("overlap")) {
        Box(modifier = box) {
            Text(text = name)
            Text(text = price, modifier = priceTag)
        }
    } else if (switches.bug("narrow-break")) {
        Column(modifier = box.height(24.dp).wrapContentHeight(align = Alignment.Top, unbounded = true)) {
            Text(text = name)
            Text(text = price, modifier = priceTag)
        }
    } else {
        Row(modifier = box, horizontalArrangement = Arrangement.SpaceBetween) {
            Text(text = name)
            Text(text = price, modifier = priceTag)
        }
    }
}

// The shipping line of the order summary.
//   untranslated-label: the label is English on an Arabic screen.
//   clipped-label:      the label is longer than its box and is cut at the box's edge.
// With both on, the English label wins.
@Composable
fun ShippingLine(halalas: Long, switches: Switches) {
    if (switches.bug("untranslated-label")) {
        LabelValueRow(
            label = stringResource(R.string.summary_shipping_english),
            value = formatSar(halalas),
            valueTag = "summary_shipping_value",
        )
    } else if (switches.bug("clipped-label")) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = stringResource(R.string.summary_shipping_long),
                modifier = Modifier.width(56.dp),
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Clip,
            )
            Text(text = formatSar(halalas), modifier = Modifier.testTag("summary_shipping_value"))
        }
    } else {
        LabelValueRow(
            label = stringResource(R.string.summary_shipping),
            value = formatSar(halalas),
            valueTag = "summary_shipping_value",
        )
    }
}

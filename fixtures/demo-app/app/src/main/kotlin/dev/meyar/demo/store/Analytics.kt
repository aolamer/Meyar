package dev.meyar.demo.store

import android.util.Log

// Firebase-format debug lines (research 12), under the tags the Firebase SDK logs with, so a reader of the real log
// parses these too. The demo app has no Firebase SDK and must not get one: the lines are written here by hand from
// this code. Only the device proof (T047) records the real ones.

// The system property the SDK reads to turn its debug view on. The value is the app's package.
private const val DEBUG_PROPERTY = "debug.firebase.analytics.app"
private const val APP_PACKAGE = "dev.meyar.demo.store"
private const val EVENT_TAG = "FA"
private const val SERVICE_TAG = "FA-SVC"
private const val CURRENCY = "SAR"
private const val VAT_PERCENT = 15.0

// Reads the property by reflection on android.os.SystemProperties. System.getProperty does not see a value that
// setprop sets while the process runs, so it would miss the switch. An unreadable property counts as off.
private fun debugPropertyValue(): String = try {
    val get = Class.forName("android.os.SystemProperties").getMethod("get", String::class.java, String::class.java)
    get.invoke(null, DEBUG_PROPERTY, "") as? String ?: ""
} catch (e: Exception) {
    ""
}

// Logs one event in both forms the SDK writes. The gate comes first: nothing is logged unless the property names
// this app.
private fun logEvent(name: String, short: String, params: String) {
    if (debugPropertyValue() != APP_PACKAGE) return
    Log.i(EVENT_TAG, "Logging event (FE): $name($short), Bundle[{ga_event_origin(_o)=app, $params}]")
    Log.v(SERVICE_TAG, "Logging event: origin=app,name=$name($short),params=Bundle[{$params}]")
}

// The VAT inside a price that includes it: 15 / 115 of the total (fixtures/demo-store/src/money.ts).
private fun vatIncludedHalalas(totalHalalas: Long): Long = Math.round(totalHalalas * VAT_PERCENT / (100.0 + VAT_PERCENT))

// The value in riyals, with VAT. The bug drops the VAT, as the web store's planted bug does (tags.ts).
private fun valueOf(halalas: Long, switches: Switches): String {
    val amount = if (switches.bug("track-value-without-vat")) halalas - vatIncludedHalalas(halalas) else halalas
    // Double.toString writes a dot whatever the locale, which the Arabic locale would not.
    return (amount / 100.0).toString()
}

private fun item(slug: String, name: String, priceHalalas: Long, quantity: Int): String =
    "Bundle[{item_id=$slug, item_name=$name, price=${priceHalalas / 100.0}, quantity=$quantity}]"

fun screenView(screenName: String) {
    logEvent("screen_view", "_vs", "screen_name=$screenName")
}

fun viewItem(switches: Switches, slug: String, name: String, priceHalalas: Long) {
    // The bug leaves items out: view_item is sent with no items parameter at all, as the web tag's request has none.
    val items = if (switches.bug("track-missing-param")) "" else ", items=[${item(slug, name, priceHalalas, 1)}]"
    logEvent("view_item", "_vi", "currency=$CURRENCY, value=${valueOf(priceHalalas, switches)}$items")
}

fun addToCart(switches: Switches, slug: String, name: String, priceHalalas: Long, quantity: Int) {
    // The bug sends no add_to_cart at all, in either form.
    if (switches.bug("track-missing-add-to-cart")) return
    val value = valueOf(priceHalalas * quantity, switches)
    logEvent(
        "add_to_cart",
        "_add",
        "currency=$CURRENCY, value=$value, items=[${item(slug, name, priceHalalas, quantity)}]",
    )
}

// The items' total, as the web store's tag and the iOS app send it (shipping is not in it), and the cart's lines.
fun beginCheckout(switches: Switches, checkout: Checkout) {
    val items = checkout.lines.joinToString(", ") { line -> item(line.slug, line.name, line.unitHalalas, line.quantity) }
    logEvent(
        "begin_checkout",
        "_bc",
        "currency=$CURRENCY, value=${valueOf(checkout.itemsHalalas, switches)}, items=[$items]",
    )
}

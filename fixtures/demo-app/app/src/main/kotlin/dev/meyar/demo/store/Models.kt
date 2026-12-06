package dev.meyar.demo.store

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

data class Product(
    val slug: String,
    val name: String,
    val category: String,
    val description: String?,
    val priceHalalas: Long,
)

data class CartLine(
    val slug: String,
    val name: String,
    val quantity: Int,
    val unitHalalas: Long,
    val lineHalalas: Long,
)

data class Cart(
    val lines: List<CartLine>,
    val itemsHalalas: Long,
)

data class PaymentMethod(
    val id: String,
    val label: String,
)

data class Checkout(
    val lines: List<CartLine>,
    val itemsHalalas: Long,
    val shippingHalalas: Long,
    val vatHalalas: Long?,
    val totalHalalas: Long,
    val acceptedPayments: List<PaymentMethod>,
)

data class Validation(
    val valid: Boolean,
    val message: String?,
)

data class Switches(
    val bugs: Set<String>,
    val traps: Set<String>,
    val variants: Set<String>,
) {
    fun bug(id: String): Boolean = id in bugs

    fun trap(id: String): Boolean = id in traps

    fun variant(id: String): Boolean = id in variants

    companion object {
        val NONE = Switches(emptySet(), emptySet(), emptySet())
    }
}

// Each parser returns null on malformed JSON and never throws.

fun parseSwitches(text: String): Switches? = parsing {
    val json = JSONObject(text)
    Switches(
        bugs = json.getJSONArray("bugs").strings(),
        traps = json.getJSONArray("traps").strings(),
        variants = json.getJSONArray("variants").strings(),
    )
}

fun parseProducts(text: String): List<Product>? = parsing {
    JSONObject(text).getJSONArray("products").mapObjects { productFrom(it) }
}

fun parseProduct(text: String): Product? = parsing {
    productFrom(JSONObject(text))
}

fun parseCart(text: String): Cart? = parsing {
    val json = JSONObject(text)
    Cart(
        lines = json.getJSONArray("lines").mapObjects { cartLineFrom(it) },
        itemsHalalas = json.getLong("itemsHalalas"),
    )
}

fun parseCheckout(text: String): Checkout? = parsing {
    val json = JSONObject(text)
    Checkout(
        lines = json.getJSONArray("lines").mapObjects { cartLineFrom(it) },
        itemsHalalas = json.getLong("itemsHalalas"),
        shippingHalalas = json.getLong("shippingHalalas"),
        vatHalalas = if (json.hasValue("vatHalalas")) json.getLong("vatHalalas") else null,
        totalHalalas = json.getLong("totalHalalas"),
        acceptedPayments = json.getJSONArray("acceptedPayments").mapObjects { payment ->
            PaymentMethod(id = payment.getString("id"), label = payment.getString("label"))
        },
    )
}

fun parseValidation(text: String): Validation? = parsing {
    val json = JSONObject(text)
    Validation(
        valid = json.getBoolean("valid"),
        message = json.optionalString("message"),
    )
}

fun parseOrderNumber(text: String): String? = parsing {
    JSONObject(text).getString("orderNumber")
}

fun parsePaymentAccepted(text: String): Boolean? = parsing {
    JSONObject(text).getBoolean("accepted")
}

private fun productFrom(json: JSONObject): Product = Product(
    slug = json.getString("slug"),
    name = json.getString("name"),
    category = json.getString("category"),
    description = json.optionalString("description"),
    priceHalalas = json.getLong("priceHalalas"),
)

private fun cartLineFrom(json: JSONObject): CartLine = CartLine(
    slug = json.getString("slug"),
    name = json.getString("name"),
    quantity = json.getInt("quantity"),
    unitHalalas = json.getLong("unitHalalas"),
    lineHalalas = json.getLong("lineHalalas"),
)

private fun JSONObject.hasValue(name: String): Boolean = has(name) && !isNull(name)

private fun JSONObject.optionalString(name: String): String? =
    if (hasValue(name)) getString(name) else null

private fun <T> JSONArray.mapObjects(transform: (JSONObject) -> T): List<T> =
    (0 until length()).map { index -> transform(getJSONObject(index)) }

private fun JSONArray.strings(): Set<String> =
    (0 until length()).map { index -> getString(index) }.toSet()

private inline fun <T> parsing(block: () -> T): T? =
    try {
        block()
    } catch (e: JSONException) {
        null
    }

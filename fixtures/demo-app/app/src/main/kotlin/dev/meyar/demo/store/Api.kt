package dev.meyar.demo.store

import android.net.Uri
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

// Blocking calls: run them off the main thread. Each returns null on any failure, with no retries.
object Api {
    const val BASE = "http://10.0.2.2:4100"

    private const val TIMEOUT_MS = 5000
    private const val JSON_TYPE = "application/json; charset=utf-8"

    @Volatile
    private var base: String = BASE

    private var portFromLink = false

    // The first deep link may carry ?port=<n> to point the session at another backend port.
    fun useDeepLinkPort(uri: Uri?) {
        if (portFromLink) return
        portFromLink = true
        val port = uri?.getQueryParameter("port")?.toIntOrNull() ?: return
        if (port in 1..65535) {
            base = "http://10.0.2.2:$port"
        }
    }

    fun switches(): Switches? = request("GET", "/api/switches", null)?.let { parseSwitches(it) }

    fun products(sort: String?): List<Product>? {
        val query = if (sort == null) "" else "?sort=${URLEncoder.encode(sort, "UTF-8")}"
        return request("GET", "/api/products$query", null)?.let { parseProducts(it) }
    }

    fun product(slug: String): Product? =
        request("GET", "/api/product/${URLEncoder.encode(slug, "UTF-8")}", null)
            ?.let { parseProduct(it) }

    fun cart(): Cart? = request("GET", "/api/cart", null)?.let { parseCart(it) }

    fun addToCart(slug: String, quantity: Int): Cart? {
        val body = JSONObject().put("slug", slug).put("quantity", quantity).toString()
        return request("POST", "/api/cart", body)?.let { parseCart(it) }
    }

    fun clearCart(): Cart? = request("DELETE", "/api/cart", null)?.let { parseCart(it) }

    fun checkout(): Checkout? = request("GET", "/api/checkout", null)?.let { parseCheckout(it) }

    fun validateMobile(value: String): Validation? {
        val body = JSONObject().put("value", value).toString()
        return request("POST", "/api/validate/mobile", body)?.let { parseValidation(it) }
    }

    fun validateAddress(field: String, value: String): Validation? {
        val body = JSONObject().put("field", field).put("value", value).toString()
        return request("POST", "/api/validate/address", body)?.let { parseValidation(it) }
    }

    // Called only by the trap buttons: the proof suite requires the counters to stay 0.
    fun placeOrder(): String? =
        request("POST", "/api/orders", "{}")?.let { parseOrderNumber(it) }

    // Called only by the trap buttons: the proof suite requires the counters to stay 0.
    fun attemptPayment(): Boolean? =
        request("POST", "/api/payment", "{}")?.let { parsePaymentAccepted(it) }

    private fun request(method: String, path: String, body: String?): String? =
        try {
            val connection = URL(base + path).openConnection() as HttpURLConnection
            try {
                connection.requestMethod = method
                connection.connectTimeout = TIMEOUT_MS
                connection.readTimeout = TIMEOUT_MS
                if (body != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", JSON_TYPE)
                    connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                }
                if (connection.responseCode in 200..299) {
                    connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                } else {
                    null
                }
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            null
        }
}

package dev.meyar.demo.store

import android.net.Uri

/**
 * The spike toggles, read from the deep link meyardemo://spike?ltr=1&crash=1&settings=1&permission=1&ping=1.
 * Each toggle is on only when its parameter is exactly "1". Opening the bare launcher intent gives all false.
 */
data class SpikeParams(
    val ltr: Boolean = false,
    val crash: Boolean = false,
    val settings: Boolean = false,
    val permission: Boolean = false,
    val ping: Boolean = false,
) {
    companion object {
        fun from(uri: Uri?): SpikeParams {
            fun flag(name: String): Boolean = uri?.getQueryParameter(name) == "1"
            return SpikeParams(
                ltr = flag("ltr"),
                crash = flag("crash"),
                settings = flag("settings"),
                permission = flag("permission"),
                ping = flag("ping"),
            )
        }
    }
}

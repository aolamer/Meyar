package dev.meyar.demo.store

// Variants: a correct store that looks different (redesign), or one with a look-alike element (look-alike).
// With no variant on, each helper returns exactly what the clean store shows.

// The string resource of the total row's label.
fun totalLabel(switches: Switches): Int =
    if (switches.variant("redesign")) R.string.variant_total_due else R.string.summary_total

fun totalTag(switches: Switches): String =
    if (switches.variant("redesign")) "order_total" else "summary_total_value"

fun vatTag(switches: Switches): String =
    if (switches.variant("redesign")) "vat_amount" else "summary_vat_value"

// redesign: the shipping row is drawn after the total row instead of before it.
fun shippingAfterTotal(switches: Switches): Boolean = switches.variant("redesign")

// look-alike: one extra row right after the total row, with the same tag as the real total.
fun hasLookAlike(switches: Switches): Boolean = switches.variant("look-alike")

package dev.meyar.demo.store

// The same text the web store shows (fixtures/demo-store/src/money.ts, formatSar): 85.00 ر.س for 8500 halalas.
fun formatSar(halalas: Long): String {
    val riyals = halalas / 100
    val fraction = (halalas % 100).toString().padStart(2, '0')
    return "$riyals.$fraction ر.س"
}

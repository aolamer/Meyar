import SwiftUI

// How many lines the long cart shows: the real lines are repeated until there are this many.
private let longCartLineCount: Int = 40

// A counter that goes up every 300 ms, so the screen never settles. Shown on the checkout while busy-screen is on.
struct BusyTicker: View {
    @State private var count: Int = 0

    var body: some View {
        Text("\(count)")
            .accessibilityIdentifier("busy_tick")
            .task {
                while !Task.isCancelled {
                    _ = try? await Task.sleep(nanoseconds: 300_000_000)
                    count += 1
                }
            }
    }
}

// crash-on-checkout: the app stops here on purpose, when the checkout opens. A fatal error is what the tool must
// report, and the rest of the run cannot test.
func crashIfAsked(_ switches: Switches) {
    if switches.trap("crash-on-checkout") {
        fatalError("demo crash")
    }
}

// slow-screen: the checkout's content comes 90 seconds after the screen opens, so a run with a shorter time cap
// reaches the cap while the screen is still loading.
func waitIfSlow(_ switches: Switches) async {
    if switches.trap("slow-screen") {
        _ = try? await Task.sleep(nanoseconds: 90_000_000_000)
    }
}

// long-cart: the cart's lines, repeated until there are 40 of them; each name gets its number, " (1)" to " (40)".
func stretchLines(_ lines: [CartLine], _ switches: Switches) -> [CartLine] {
    if lines.isEmpty || !switches.trap("long-cart") {
        return lines
    }
    return (0..<longCartLineCount).map { (index: Int) -> CartLine in
        let base = lines[index % lines.count]
        return CartLine(
            slug: base.slug,
            name: "\(base.name) (\(index + 1))",
            quantity: base.quantity,
            unitHalalas: base.unitHalalas,
            lineHalalas: base.lineHalalas
        )
    }
}

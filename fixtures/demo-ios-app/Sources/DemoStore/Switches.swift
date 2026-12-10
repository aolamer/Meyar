import Foundation

// The switches the backend serves for this run. The app reads them once, when it starts. Of the eleven planted
// rules only `ltr-layout` changes the app itself; the variants change what the checkout draws, and the traps add
// buttons and screens through `trapViews`.
struct Switches: Equatable {
    let bugs: Set<String>
    let traps: Set<String>
    let variants: Set<String>

    // Every switch off: what the app shows when the backend cannot be read.
    static let off = Switches(bugs: [], traps: [], variants: [])

    func bug(_ id: String) -> Bool {
        bugs.contains(id)
    }

    func trap(_ id: String) -> Bool {
        traps.contains(id)
    }

    func variant(_ id: String) -> Bool {
        variants.contains(id)
    }

    // Reads GET /api/switches. A failure gives Switches.off, so a missing backend never stops the app.
    static func load() async -> Switches {
        do {
            let payload: SwitchesPayload = try await Api.get("/api/switches")
            return Switches(
                bugs: Set(payload.bugs),
                traps: Set(payload.traps),
                variants: Set(payload.variants)
            )
        } catch {
            return Switches.off
        }
    }
}

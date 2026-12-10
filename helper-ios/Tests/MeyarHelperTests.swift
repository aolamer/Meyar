import XCTest

/// The one test. It starts the server and waits until /shutdown arrives, so the runner stays alive for the run.
final class MeyarHelperTests: XCTestCase {
    func testServeUntilShutdown() {
        guard let config = HelperConfig.fromEnvironment() else {
            XCTFail("the helper's environment is incomplete")
            return
        }
        let stopped = expectation(description: "shutdown")
        let server = Server(config: config,
                            route: { request in Routes.handle(request, app: config.app) },
                            onStop: { stopped.fulfill() })
        do {
            try server.start()
        } catch {
            XCTFail("the helper could not bind its loopback port")
            return
        }
        // A very long wait; the wait runs the main run loop, which the main-thread XCUI calls need.
        wait(for: [stopped], timeout: 21_600)
        server.stop()
    }
}

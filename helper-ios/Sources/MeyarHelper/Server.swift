import Foundation
import Network

/// The three values the runner is given when it starts. They never change.
struct HelperConfig {
    let port: UInt16
    let token: [UInt8]
    let app: String

    static func fromEnvironment() -> HelperConfig? {
        let env = ProcessInfo.processInfo.environment
        guard let portText = env["MEYAR_PORT"], let port = UInt16(portText), port > 0,
              let token = env["MEYAR_TOKEN"], !token.isEmpty, let app = env["MEYAR_APP"], !app.isEmpty else { return nil }
        return HelperConfig(port: port, token: Array(token.utf8), app: app)
    }
}

struct HTTPRequest {
    let method: String
    let path: String
    let body: Data
}

struct HTTPResponse {
    let status: Int
    let json: [String: Any]?
    /// True when the server must stop after this reply (the /shutdown route).
    let stops: Bool

    init(status: Int, json: [String: Any]? = nil, stops: Bool = false) {
        self.status = status
        self.json = json
        self.stops = stops
    }
}

enum HelperError: Error {
    case badPort
}

/// A tiny HTTP/1.1 server on the loopback address. It serves one request at a time and closes each connection.
final class Server {
    static let maxHeaderBytes = 8_192
    static let maxBodyBytes = 4_096

    private let config: HelperConfig
    private let route: (HTTPRequest) -> HTTPResponse
    private let onStop: () -> Void
    private let queue = DispatchQueue(label: "meyar-helper-server")
    private var listener: NWListener?
    private var busy = false
    private var stopped = false

    init(config: HelperConfig, route: @escaping (HTTPRequest) -> HTTPResponse, onStop: @escaping () -> Void) {
        self.config = config
        self.route = route
        self.onStop = onStop
    }

    /// Binds 127.0.0.1 on the configured port. Throws when the port is unusable or taken.
    func start() throws {
        let maybePort: NWEndpoint.Port? = NWEndpoint.Port(rawValue: config.port)
        guard let port = maybePort else { throw HelperError.badPort }
        // The address is required and only the loopback interface is used. The port is already in the endpoint;
        // passing it to the listener as well fails.
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(IPv4Address.loopback), port: port)
        params.requiredInterfaceType = .loopback
        let listener = try NWListener(using: params)
        listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
        listener.stateUpdateHandler = { [weak self] state in if case .failed = state { self?.stop() } }
        listener.start(queue: queue)
        self.listener = listener
    }

    /// Ends the listener and tells the test that the run is over. Safe to call twice.
    func stop() {
        queue.async { [weak self] in
            guard let self = self, !self.stopped else { return }
            self.stopped = true
            self.listener?.cancel()
            self.listener = nil
            self.onStop()
        }
    }

    private func accept(_ connection: NWConnection) {
        connection.start(queue: queue)
        if busy {
            connection.send(content: Server.wire(HTTPResponse(status: 503)),
                            completion: .contentProcessed { _ in connection.cancel() })
            return
        }
        busy = true
        receive(connection, buffer: Data())
    }

    private func receive(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1,
                           maximumLength: Server.maxHeaderBytes + Server.maxBodyBytes) { [weak self] data, _, closed, error in
            guard let self = self else { return }
            if error != nil { return self.finish(connection) }
            self.parse(buffer + (data ?? Data()), connection, closed: closed)
        }
    }

    private func parse(_ bytes: Data, _ connection: NWConnection, closed: Bool) {
        guard let split = bytes.range(of: Data("\r\n\r\n".utf8)) else {
            if bytes.count > Server.maxHeaderBytes { return reply(connection, HTTPResponse(status: 431)) }
            if closed { return finish(connection) }
            return receive(connection, buffer: bytes)
        }
        guard split.lowerBound <= Server.maxHeaderBytes else { return reply(connection, HTTPResponse(status: 431)) }
        guard let head = HTTPHead.parse(Data(bytes[..<split.lowerBound])) else {
            return reply(connection, HTTPResponse(status: 400))
        }
        guard head.length <= Server.maxBodyBytes else { return reply(connection, HTTPResponse(status: 413)) }
        let bodyStart = split.upperBound
        if bytes.count - bodyStart < head.length {
            if closed { return reply(connection, HTTPResponse(status: 400)) }
            return receive(connection, buffer: bytes)
        }
        // The token is checked first: a missing or wrong one gets 401 and no body.
        guard let token = head.token, constantTimeEqual(token, config.token) else {
            return reply(connection, HTTPResponse(status: 401))
        }
        let body = Data(bytes[bodyStart..<(bodyStart + head.length)])
        reply(connection, route(HTTPRequest(method: head.method, path: head.path, body: body)))
    }

    private func reply(_ connection: NWConnection, _ response: HTTPResponse) {
        connection.send(content: Server.wire(response), completion: .contentProcessed { [weak self] _ in
            connection.cancel()
            self?.busy = false
            if response.stops { self?.stop() }
        })
    }

    private func finish(_ connection: NWConnection) {
        connection.cancel()
        busy = false
    }

    private static func wire(_ response: HTTPResponse) -> Data {
        let reasons: [Int: String] = [200: "OK", 400: "Bad Request", 401: "Unauthorized", 404: "Not Found",
                                      409: "Conflict", 413: "Payload Too Large", 431: "Request Header Fields Too Large",
                                      503: "Service Unavailable"]
        let body: Data = response.json.flatMap { try? JSONSerialization.data(withJSONObject: $0) } ?? Data()
        let head = "HTTP/1.1 \(response.status) \(reasons[response.status] ?? "Error")\r\n"
            + "Content-Type: application/json\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        return Data(head.utf8) + body
    }

    /// Compares two byte strings without stopping at the first difference.
    private func constantTimeEqual(_ a: [UInt8], _ b: [UInt8]) -> Bool {
        var difference = a.count ^ b.count
        for i in 0..<max(a.count, b.count) {
            difference |= Int((i < a.count ? a[i] : 0) ^ (i < b.count ? b[i] : 0))
        }
        return difference == 0
    }
}

/// The parts of the request head the server needs: the request line, the token and the body length.
struct HTTPHead {
    let method: String
    let path: String
    let token: [UInt8]?
    let length: Int

    static func parse(_ head: Data) -> HTTPHead? {
        let lines = String(decoding: head, as: UTF8.self).components(separatedBy: "\r\n")
        guard let requestLine = lines.first else { return nil }
        let parts = requestLine.split(separator: " ")
        guard parts.count == 3 else { return nil }
        var token: [UInt8]?
        var length = 0
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let name = line[..<colon].lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            if name == "x-meyar-token" {
                if token != nil { return nil }
                token = Array(value.utf8)
            } else if name == "content-length" {
                guard let parsed = Int(value), parsed >= 0 else { return nil }
                length = parsed
            }
        }
        // The path is the target without any query string.
        return HTTPHead(method: String(parts[0]), path: String(parts[1].prefix { $0 != "?" }), token: token, length: length)
    }
}

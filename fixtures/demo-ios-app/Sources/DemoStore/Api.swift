import Foundation

// Errors from the demo backend. A call either returns its answer or throws one of these.
enum ApiError: Error {
    case badURL
    case badStatus(Int)
}

// The demo backend's API, read and written with URLSession and no other library. Nothing retries: a failed call
// throws, and the screen shows the backend-error text.
enum Api {
    // The backend listens on 127.0.0.1:4100. The proof suite starts it on a free port and passes that port in the
    // MEYAR_DEMO_PORT environment variable, so the app reads the port from there when it is a valid number.
    static let port: Int = {
        let raw = ProcessInfo.processInfo.environment["MEYAR_DEMO_PORT"] ?? ""
        if let value = Int(raw), value >= 1, value <= 65535 {
            return value
        }
        return 4100
    }()

    static let base: String = "http://127.0.0.1:\(Api.port)"

    static func get<Reply: Decodable>(_ path: String) async throws -> Reply {
        let request = try makeRequest(method: "GET", path: path, body: nil)
        return try await send(request)
    }

    static func post<Body: Encodable, Reply: Decodable>(_ path: String, _ body: Body) async throws -> Reply {
        let data = try JSONEncoder().encode(body)
        let request = try makeRequest(method: "POST", path: path, body: data)
        return try await send(request)
    }

    private static func makeRequest(method: String, path: String, body: Data?) throws -> URLRequest {
        guard let url = URL(string: base + path) else {
            throw ApiError.badURL
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        // Five seconds, as the Android app allows; a backend that is not running fails quickly on 127.0.0.1.
        request.timeoutInterval = 5
        if let body = body {
            request.httpBody = body
            request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        return request
    }

    private static func send<Reply: Decodable>(_ request: URLRequest) async throws -> Reply {
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw ApiError.badStatus(0)
        }
        guard (200..<300).contains(http.statusCode) else {
            throw ApiError.badStatus(http.statusCode)
        }
        return try JSONDecoder().decode(Reply.self, from: data)
    }
}

// The state of one screen's load: it is loading, it has the answer, or the load failed.
enum Loadable<Value> {
    case loading
    case loaded(Value)
    case failed
}

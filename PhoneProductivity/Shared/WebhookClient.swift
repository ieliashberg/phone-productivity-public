import Foundation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public enum WebhookClient {
    public static func buildRequest(url: URL, username: String, content: String) throws -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "username": username,
            "content": content
        ], options: [])
        return request
    }

    public static func send(
        url: URL,
        username: String,
        content: String,
        session: URLSession = .shared
    ) async -> String? {
        let request: URLRequest
        do {
            request = try buildRequest(url: url, username: username, content: content)
        } catch {
            return "Failed to encode webhook request."
        }

        do {
            let (_, response) = try await session.data(for: request)
            guard let httpResponse = response as? HTTPURLResponse else {
                return "Webhook request returned no HTTP response."
            }

            if (200...299).contains(httpResponse.statusCode) {
                return nil
            }

            return "Notification endpoint returned HTTP \(httpResponse.statusCode)."
        } catch {
            return "Webhook request failed: \(error.localizedDescription)"
        }
    }
}

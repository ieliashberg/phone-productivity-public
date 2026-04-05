import Foundation
import XCTest
@testable import PhoneProductivityNative

final class URLProtocolStub: URLProtocol {
    static var requestHandler: ((URLRequest) throws -> (HTTPURLResponse, Data))?

    override class func canInit(with request: URLRequest) -> Bool {
        true
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest {
        request
    }

    override func startLoading() {
        guard let requestHandler = Self.requestHandler else {
            client?.urlProtocol(self, didFailWithError: NSError(domain: "URLProtocolStub", code: 1))
            return
        }

        do {
            let (response, data) = try requestHandler(request)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}

final class WebhookClientTests: XCTestCase {
    override func tearDown() {
        URLProtocolStub.requestHandler = nil
        super.tearDown()
    }

    func testBuildRequestEncodesExpectedPayload() throws {
        let url = URL(string: "https://discord.com/api/webhooks/123/token")!
        let request = try WebhookClient.buildRequest(
            url: url,
            username: "PhoneProductivity Debug",
            content: "hello"
        )

        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")

        let payload = try XCTUnwrap(request.httpBody)
        let decoded = try JSONSerialization.jsonObject(with: payload) as? [String: String]
        XCTAssertEqual(decoded?["username"], "PhoneProductivity Debug")
        XCTAssertEqual(decoded?["content"], "hello")
    }

    func testSendReturnsNilOnSuccess() async {
        let session = makeSession { request in
            XCTAssertEqual(request.url?.absoluteString, "https://discord.com/api/webhooks/123/token")
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 204,
                httpVersion: nil,
                headerFields: nil
            )!
            return (response, Data())
        }

        let errorMessage = await WebhookClient.send(
            url: URL(string: "https://discord.com/api/webhooks/123/token")!,
            username: "PhoneProductivity Debug",
            content: "hello",
            session: session
        )

        XCTAssertNil(errorMessage)
    }

    func testSendReturnsHTTPFailureMessage() async {
        let session = makeSession { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 401,
                httpVersion: nil,
                headerFields: nil
            )!
            return (response, Data())
        }

        let errorMessage = await WebhookClient.send(
            url: URL(string: "https://discord.com/api/webhooks/123/token")!,
            username: "PhoneProductivity Debug",
            content: "hello",
            session: session
        )

        XCTAssertEqual(errorMessage, "Notification endpoint returned HTTP 401.")
    }

    func testSendReturnsTransportFailureMessage() async {
        let session = makeSession { _ in
            throw URLError(.notConnectedToInternet)
        }

        let errorMessage = await WebhookClient.send(
            url: URL(string: "https://discord.com/api/webhooks/123/token")!,
            username: "PhoneProductivity Debug",
            content: "hello",
            session: session
        )

        XCTAssertNotNil(errorMessage)
        XCTAssertTrue(errorMessage?.contains("Webhook request failed") == true)
    }

    private func makeSession(
        requestHandler: @escaping (URLRequest) throws -> (HTTPURLResponse, Data)
    ) -> URLSession {
        URLProtocolStub.requestHandler = requestHandler
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [URLProtocolStub.self]
        return URLSession(configuration: configuration)
    }
}

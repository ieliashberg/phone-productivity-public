import Foundation
import XCTest
@testable import PhoneProductivityNative

final class NotificationEndpointValidatorTests: XCTestCase {
    func testDiscordCompatibilitySuffixIsNormalized() {
        let result = NotificationEndpointValidator.validate("https://discord.com/api/webhooks/123/token/slack")

        guard case .success(let configuration) = result else {
            return XCTFail("Expected Discord webhook validation to succeed.")
        }

        XCTAssertEqual(configuration.transport, .discord)
        XCTAssertEqual(configuration.url.absoluteString, "https://discord.com/api/webhooks/123/token")
        XCTAssertEqual(configuration.normalized, true)
        XCTAssertEqual(configuration.normalizedFromSuffix, "slack")
    }

    func testGenericBackendEndpointIsAccepted() {
        let result = NotificationEndpointValidator.validate("https://notify.example.com/violations")

        guard case .success(let configuration) = result else {
            return XCTFail("Expected backend endpoint validation to succeed.")
        }

        XCTAssertEqual(configuration.transport, .backend)
        XCTAssertEqual(configuration.url.absoluteString, "https://notify.example.com/violations")
        XCTAssertEqual(configuration.normalized, false)
    }

    func testDiscordHostStillRequiresWebhookShape() {
        let result = NotificationEndpointValidator.validate("https://discord.com/not-a-webhook")

        guard case .failure(let error) = result else {
            return XCTFail("Expected malformed Discord endpoint validation to fail.")
        }

        XCTAssertEqual(error, .invalidDiscordWebhookURL)
        XCTAssertEqual(error.message, "Webhook URL must look like https://discord.com/api/webhooks/<id>/<token>.")
    }
}

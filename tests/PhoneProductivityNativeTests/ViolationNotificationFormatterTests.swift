import Foundation
import XCTest
@testable import PhoneProductivityNative

final class ViolationNotificationFormatterTests: XCTestCase {
    func testShortsViolationsUseCaptainConsequencesBranding() {
        let payload = ViolationNotificationFormatter.makeDiscordPayload(
            violationType: "shorts",
            occurredAt: "2026-03-31T12:00:00.000Z",
            title: "Ignored for shorts",
            url: "https://m.youtube.com/shorts/abc123",
            details: [
                "profileName": "Taylor",
                "dailyShortsCount": 1,
                "warningReasons": [
                    [
                        "violationType": "shorts",
                        "triggerValue": 1
                    ]
                ]
            ]
        )

        XCTAssertEqual(payload.username, "Captain Consequences")
        XCTAssertEqual(payload.content, "Taylor watched 1 Short today. An inspiring lack of restraint.")
    }

    func testTimeViolationsUseTheTimeTemplateSet() {
        let payload = ViolationNotificationFormatter.makeDiscordPayload(
            violationType: "time",
            occurredAt: "2026-03-31T12:00:00.000Z",
            title: "Ignored for time",
            url: "https://m.youtube.com/watch?v=abc123",
            details: [
                "profileName": "Taylor",
                "dailyYoutubeSeconds": 2700,
                "warningReasons": [
                    [
                        "violationType": "time",
                        "triggerValue": 2700
                    ]
                ]
            ]
        )

        XCTAssertEqual(payload.username, "Captain Consequences")
        XCTAssertEqual(payload.content, "Taylor hit 45 minutes on YouTube today. Focus was declared missing at the scene.")
    }

    func testInstagramReelViolationsUseInstagramLabels() {
        let payload = ViolationNotificationFormatter.makeDiscordPayload(
            violationType: "shorts",
            occurredAt: "2026-03-31T12:00:00.000Z",
            title: "Ignored for reels",
            url: "https://www.instagram.com/reel/abc123/",
            details: [
                "profileName": "Taylor",
                "platformId": "instagram",
                "platformDisplayName": "Instagram",
                "shortFormLabelSingular": "Reel",
                "shortFormLabelPlural": "Reels",
                "dailyShortFormCount": 1,
                "warningReasons": [
                    [
                        "violationType": "shorts",
                        "triggerValue": 1
                    ]
                ]
            ]
        )

        XCTAssertEqual(payload.username, "Captain Consequences")
        XCTAssertEqual(payload.content, "Taylor watched 1 Reel today. An inspiring lack of restraint.")
    }

    func testUnknownViolationTypesKeepTheDetailedFallback() {
        let payload = ViolationNotificationFormatter.makeDiscordPayload(
            violationType: "manual-test",
            occurredAt: "2026-03-31T12:00:00.000Z",
            title: "Fixture Video",
            url: "https://m.youtube.com/watch?v=abc123",
            details: [
                "profileName": "Taylor",
                "source": "native-test"
            ]
        )

        XCTAssertEqual(payload.username, "Captain Consequences")
        XCTAssertEqual(
            payload.content,
            """
            Taylor triggered this violation.
            Violation: manual-test
            When: 2026-03-31T12:00:00.000Z
            Title: Fixture Video
            URL: https://m.youtube.com/watch?v=abc123
            Details: {"source":"native-test"}
            """
        )
    }
}

import Foundation

public enum NotificationEndpointTransport: String, Equatable {
    case discord
    case relay
    case backend
}

public struct NotificationEndpointConfiguration: Equatable {
    public let url: URL
    public let transport: NotificationEndpointTransport
    public let normalized: Bool
    public let normalizedFromSuffix: String?

    public init(
        url: URL,
        transport: NotificationEndpointTransport,
        normalized: Bool = false,
        normalizedFromSuffix: String? = nil
    ) {
        self.url = url
        self.transport = transport
        self.normalized = normalized
        self.normalizedFromSuffix = normalizedFromSuffix
    }
}

public enum NotificationEndpointValidationError: Error, Equatable {
    case invalidURL
    case invalidScheme
    case missingHost
    case discordRequiresHTTPS
    case invalidDiscordWebhookURL

    public var message: String {
        switch self {
        case .invalidURL, .missingHost:
            return "Notification endpoint URL is invalid."
        case .invalidScheme:
            return "Notification endpoint URL must use http or https."
        case .discordRequiresHTTPS:
            return "Discord webhook URL must use https."
        case .invalidDiscordWebhookURL:
            return "Webhook URL must look like https://discord.com/api/webhooks/<id>/<token>."
        }
    }
}

public enum NotificationEndpointValidator {
    private static let relayEndpointPath = "/discord-relay"
    private static let discordHosts: Set<String> = [
        "discord.com",
        "canary.discord.com",
        "ptb.discord.com"
    ]

    public static func validate(_ endpointURLString: String) -> Result<NotificationEndpointConfiguration, NotificationEndpointValidationError> {
        guard let url = URL(string: endpointURLString) else {
            return .failure(.invalidURL)
        }

        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            return .failure(.invalidScheme)
        }

        guard let host = url.host?.lowercased(), !host.isEmpty else {
            return .failure(.missingHost)
        }

        if discordHosts.contains(host) {
            guard scheme == "https" else {
                return .failure(.discordRequiresHTTPS)
            }

            let normalizedDiscordResult = normalizeDiscordWebhookURL(url)
            switch normalizedDiscordResult {
            case .success(let configuration):
                return .success(configuration)
            case .failure(let error):
                return .failure(error)
            }
        }

        if isLocalRelayHost(host), normalizedPath(url.path) == relayEndpointPath {
            return .success(NotificationEndpointConfiguration(
                url: url,
                transport: .relay
            ))
        }

        return .success(NotificationEndpointConfiguration(
            url: url,
            transport: .backend
        ))
    }

    private static func normalizeDiscordWebhookURL(_ url: URL) -> Result<NotificationEndpointConfiguration, NotificationEndpointValidationError> {
        let pathSegments = url.path.split(separator: "/").map(String.init)
        let hasRawWebhookPath = pathSegments.count == 4
            && pathSegments[0] == "api"
            && pathSegments[1] == "webhooks"
            && !pathSegments[2].isEmpty
            && !pathSegments[3].isEmpty

        if hasRawWebhookPath {
            return .success(NotificationEndpointConfiguration(
                url: url,
                transport: .discord
            ))
        }

        let hasCompatibilitySuffix = pathSegments.count == 5
            && pathSegments[0] == "api"
            && pathSegments[1] == "webhooks"
            && !pathSegments[2].isEmpty
            && !pathSegments[3].isEmpty
            && (pathSegments[4] == "slack" || pathSegments[4] == "github")

        guard hasCompatibilitySuffix else {
            return .failure(.invalidDiscordWebhookURL)
        }

        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return .failure(.invalidURL)
        }
        components.path = "/" + pathSegments.prefix(4).joined(separator: "/")
        components.query = nil
        components.fragment = nil

        guard let normalizedURL = components.url else {
            return .failure(.invalidURL)
        }

        return .success(NotificationEndpointConfiguration(
            url: normalizedURL,
            transport: .discord,
            normalized: true,
            normalizedFromSuffix: pathSegments[4]
        ))
    }

    private static func normalizedPath(_ path: String) -> String {
        let trimmed = path.replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
        return trimmed.isEmpty ? "/" : trimmed
    }

    private static func isLocalRelayHost(_ host: String) -> Bool {
        if host == "localhost" || host.hasSuffix(".local") {
            return true
        }

        return isPrivateIPv4Host(host)
    }

    private static func isPrivateIPv4Host(_ host: String) -> Bool {
        let segments = host.split(separator: ".")
        guard segments.count == 4 else {
            return false
        }

        let octets = segments.compactMap { Int($0) }
        guard octets.count == 4 else {
            return false
        }

        let first = octets[0]
        let second = octets[1]

        return first == 10
            || first == 127
            || (first == 172 && second >= 16 && second <= 31)
            || (first == 192 && second == 168)
    }
}

public struct NotificationMessagePayload: Equatable {
    public let username: String
    public let content: String

    public init(username: String, content: String) {
        self.username = username
        self.content = content
    }
}

public enum ViolationNotificationFormatter {
    public static let botDisplayName = "Captain Consequences"

    private static let shortsRetriggerCount = 10
    private static let firstTimeTriggerMinutes = 30
    private static let timeRetriggerMinutes = 15

    public static func makeDiscordPayload(
        violationType: String,
        occurredAt: String,
        title: String,
        url: String,
        details: [String: Any]
    ) -> NotificationMessagePayload {
        NotificationMessagePayload(
            username: botDisplayName,
            content: makeContent(
                violationType: violationType,
                occurredAt: occurredAt,
                title: title,
                url: url,
                details: details
            )
        )
    }

    private static func makeContent(
        violationType: String,
        occurredAt: String,
        title: String,
        url: String,
        details: [String: Any]
    ) -> String {
        switch violationType {
        case "shorts":
            if let shortsCount = shortsCount(from: details) {
                return shortsTemplate(for: shortsCount, details: details)
            }
        case "time":
            if let totalMinutes = totalMinutes(from: details) {
                return timeTemplate(
                    for: totalMinutes,
                    platformDisplayName: platformDisplayName(from: details),
                    details: details
                )
            }
        default:
            break
        }

        return genericContent(
            violationType: violationType,
            occurredAt: occurredAt,
            title: title,
            url: url,
            details: details
        )
    }

    private static func shortsCount(from details: [String: Any]) -> Int? {
        if let triggerValue = warningTriggerValue(for: "shorts", from: details), triggerValue > 0 {
            return triggerValue
        }

        let rawCount = details["dailyShortFormCount"] ?? details["dailyShortsCount"]
        if let dailyShortsCount = integerValue(rawCount), dailyShortsCount > 0 {
            return dailyShortsCount
        }

        return nil
    }

    private static func totalMinutes(from details: [String: Any]) -> Int? {
        let seconds = warningTriggerValue(for: "time", from: details)
            ?? integerValue(details["dailyUsageSeconds"] ?? details["dailyYoutubeSeconds"])

        guard let seconds, seconds > 0 else {
            return nil
        }

        return max(1, Int((Double(seconds) / 60.0).rounded()))
    }

    private static func platformDisplayName(from details: [String: Any]) -> String {
        if let platformDisplayName = details["platformDisplayName"] as? String {
            let trimmed = platformDisplayName.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
        }

        if let platformId = (details["platformId"] as? String)?.lowercased() {
            if platformId == "instagram" {
                return "Instagram"
            }
        }

        return "YouTube"
    }

    private static func profileName(from details: [String: Any]) -> String? {
        guard let profileName = details["profileName"] as? String else {
            return nil
        }

        let trimmed = profileName.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private static func namedViolationSentence(_ sentence: String, details: [String: Any]) -> String {
        guard let profileName = profileName(from: details) else {
            return sentence
        }

        guard let firstCharacter = sentence.first else {
            return profileName
        }

        return profileName + " " + firstCharacter.lowercased() + String(sentence.dropFirst())
    }

    private static func shortFormLabels(from details: [String: Any]) -> (singular: String, plural: String) {
        let singular = (details["shortFormLabelSingular"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let plural = (details["shortFormLabelPlural"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let resolvedSingular = (singular?.isEmpty == false) ? singular! : "Short"
        let resolvedPlural = (plural?.isEmpty == false) ? plural! : "\(resolvedSingular)s"

        return (resolvedSingular, resolvedPlural)
    }

    private static func displayDetails(from details: [String: Any]) -> [String: Any] {
        Dictionary(uniqueKeysWithValues: details.filter { $0.key != "profileName" })
    }

    private static func warningTriggerValue(for violationType: String, from details: [String: Any]) -> Int? {
        let matchingReason = warningReasons(from: details).first { reason in
            (reason["violationType"] as? String) == violationType
        }

        return integerValue(matchingReason?["triggerValue"])
    }

    private static func warningReasons(from details: [String: Any]) -> [[String: Any]] {
        details["warningReasons"] as? [[String: Any]] ?? []
    }

    private static func integerValue(_ value: Any?) -> Int? {
        switch value {
        case let intValue as Int:
            return intValue
        case let doubleValue as Double where doubleValue.isFinite:
            return Int(doubleValue.rounded())
        case let floatValue as Float where floatValue.isFinite:
            return Int(floatValue.rounded())
        case let number as NSNumber:
            return number.intValue
        case let stringValue as String:
            return Int(stringValue)
        default:
            return nil
        }
    }

    private static func shortsTemplate(for shortsCount: Int, details: [String: Any]) -> String {
        let normalizedCount = max(1, shortsCount)
        let templateIndex = ((normalizedCount - 1) / shortsRetriggerCount) % 5
        let labels = shortFormLabels(from: details)
        let shortsLabel = "\(normalizedCount) " + (normalizedCount == 1 ? labels.singular : labels.plural)

        switch templateIndex {
        case 0:
            return namedViolationSentence(
                "Watched \(shortsLabel) today. An inspiring lack of restraint.",
                details: details
            )
        case 1:
            return namedViolationSentence(
                "Hit \(shortsLabel) today. The algorithm thanks you for your continued service.",
                details: details
            )
        case 2:
            return namedViolationSentence(
                "Watched \(shortsLabel) today. Self-control remains unavailable at this time.",
                details: details
            )
        case 3:
            return namedViolationSentence(
                "Reached \(shortsLabel) today. The group is impressed in the wrong way.",
                details: details
            )
        default:
            return namedViolationSentence(
                "Logged \(shortsLabel) today. Discipline was invited and did not attend.",
                details: details
            )
        }
    }

    private static func timeTemplate(for totalMinutes: Int, platformDisplayName: String, details: [String: Any]) -> String {
        let normalizedMinutes = max(firstTimeTriggerMinutes, totalMinutes)
        let templateIndex = ((normalizedMinutes - firstTimeTriggerMinutes) / timeRetriggerMinutes) % 5
        let minuteLabel = "\(normalizedMinutes) minute" + (normalizedMinutes == 1 ? "" : "s")

        switch templateIndex {
        case 0:
            return namedViolationSentence(
                "Spent \(minuteLabel) on \(platformDisplayName) today. Productivity was not selected.",
                details: details
            )
        case 1:
            return namedViolationSentence(
                "Hit \(minuteLabel) on \(platformDisplayName) today. Focus was declared missing at the scene.",
                details: details
            )
        case 2:
            return namedViolationSentence(
                "Spent \(minuteLabel) on \(platformDisplayName) today. A bold choice with witnesses present.",
                details: details
            )
        case 3:
            return namedViolationSentence(
                "Reached \(minuteLabel) on \(platformDisplayName) today. The council notes this was entirely preventable.",
                details: details
            )
        default:
            return namedViolationSentence(
                "Logged \(minuteLabel) on \(platformDisplayName) today. The chat will remember this.",
                details: details
            )
        }
    }

    private static func genericContent(
        violationType: String,
        occurredAt: String,
        title: String,
        url: String,
        details: [String: Any]
    ) -> String {
        var contentLines = [
            "Violation: \(violationType)",
            "When: \(occurredAt)"
        ]

        if let profileName = profileName(from: details) {
            contentLines.insert("\(profileName) triggered this violation.", at: 0)
        }

        if !title.isEmpty {
            contentLines.append("Title: \(title)")
        }

        if !url.isEmpty {
            contentLines.append("URL: \(url)")
        }

        let displayDetails = displayDetails(from: details)
        if
            !displayDetails.isEmpty,
            JSONSerialization.isValidJSONObject(displayDetails),
            let detailsData = try? JSONSerialization.data(withJSONObject: displayDetails, options: [.sortedKeys]),
            let detailsString = String(data: detailsData, encoding: .utf8)
        {
            contentLines.append("Details: \(detailsString)")
        }

        return contentLines.joined(separator: "\n")
    }
}

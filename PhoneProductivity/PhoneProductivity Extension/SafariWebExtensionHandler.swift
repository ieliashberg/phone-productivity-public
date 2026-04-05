import SafariServices
import Foundation
import os.log

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private static let appGroupIdentifier = "group.com.example.phoneproductivity"
    private static let profileNameDefaultsKey = "profileName"
    private static let webhookURLDefaultsKey = "discordWebhookURL"
    private static let hideYouTubeShortsDefaultsKey = "hideYouTubeShorts"
    private static let hideInstagramReelsDefaultsKey = "hideInstagramReels"
    private static let dashboardSnapshotDefaultsKey = "dashboardSnapshot"
    private static let extensionDebugLogDefaultsKey = "extensionDebugLog"
    private static let extensionDebugLogLimit = 40

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem

        let profile: UUID?
        if #available(iOS 17.0, macOS 14.0, *) {
            profile = request?.userInfo?[SFExtensionProfileKey] as? UUID
        } else {
            profile = request?.userInfo?["profile"] as? UUID
        }

        let message: Any?
        if #available(iOS 15.0, macOS 11.0, *) {
            message = request?.userInfo?[SFExtensionMessageKey]
        } else {
            message = request?.userInfo?["message"]
        }

        os_log(.default, "Received native message: %@ (profile: %@)", String(describing: message), profile?.uuidString ?? "none")

        guard let payload = message as? [String: Any] else {
            self.complete(context: context, payload: [
                "ok": false,
                "error": "Invalid native message payload."
            ])
            return
        }

        let command = payload["command"] as? String ?? ""
        switch command {
        case "getWebhookConfig":
            self.complete(context: context, payload: [
                "ok": true,
                "webhookURL": self.loadWebhookURL() ?? "",
                "profileName": self.loadProfileName() ?? ""
            ])
        case "getShortFormVisibilityConfig":
            self.complete(context: context, payload: [
                "ok": true,
                "hideYouTubeShorts": self.loadHideYouTubeShorts(),
                "hideInstagramReels": self.loadHideInstagramReels()
            ])
        case "saveDashboardSnapshot":
            if let snapshot = payload["snapshot"] as? [String: Any] {
                self.saveDashboardSnapshot(snapshot)
                self.complete(context: context, payload: [
                    "ok": true
                ])
            } else {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": "Missing dashboard snapshot payload."
                ])
            }
        case "clearDashboardSnapshot":
            self.clearDashboardSnapshot()
            self.complete(context: context, payload: [
                "ok": true
            ])
        case "getTrackingResetConfig":
            guard let trackingResetToken = self.makeTrackingResetToken() else {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": "Unable to compute tracking reset token."
                ])
                return
            }

            self.complete(context: context, payload: [
                "ok": true,
                "trackingResetToken": trackingResetToken
            ])
        case "saveWebhookConfig":
            let webhookURLString = (payload["webhookURL"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            self.saveWebhookURL(webhookURLString)
            self.complete(context: context, payload: [
                "ok": true,
                "webhookURL": webhookURLString
            ])
        case "appendDebugLog":
            if let entry = payload["entry"] as? [String: Any] {
                self.appendDebugLog(entry)
                self.complete(context: context, payload: [
                    "ok": true
                ])
            } else {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": "Missing debug log entry."
                ])
            }
        case "reportViolation":
            self.handleViolationReport(payload, context: context)
        default:
            self.complete(context: context, payload: [
                "ok": false,
                "error": "Unknown native command: \(command)"
            ])
        }
    }

    private func handleViolationReport(_ payload: [String: Any], context: NSExtensionContext) {
        guard let violationType = payload["violationType"] as? String, !violationType.isEmpty else {
            self.complete(context: context, payload: [
                "ok": false,
                "error": "Missing violationType."
            ])
            return
        }

        guard
            let webhookURLString = self.loadWebhookURL(),
            !webhookURLString.isEmpty
        else {
            self.complete(context: context, payload: [
                "ok": false,
                "error": "Notification endpoint URL is not configured in the app."
            ])
            return
        }

        let validationResult = NotificationEndpointValidator.validate(webhookURLString)
        guard case .success(let endpoint) = validationResult else {
            if case .failure(let error) = validationResult {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": error.message
                ])
            }
            return
        }

        let url = payload["url"] as? String ?? ""
        let title = payload["title"] as? String ?? ""
        let occurredAt = payload["occurredAt"] as? String ?? ISO8601DateFormatter().string(from: Date())
        let details = payload["details"] as? [String: Any] ?? [:]
        let notificationPayload = ViolationNotificationFormatter.makeDiscordPayload(
            violationType: violationType,
            occurredAt: occurredAt,
            title: title,
            url: url,
            details: details
        )

        let body: [String: Any] = [
            "username": notificationPayload.username,
            "content": notificationPayload.content
        ]

        var request = URLRequest(url: endpoint.url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [])
        } catch {
            self.complete(context: context, payload: [
                "ok": false,
                "error": "Failed to encode webhook payload."
            ])
            return
        }

        URLSession.shared.dataTask(with: request) { _, response, error in
            if let error {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": "Webhook request failed: \(error.localizedDescription)"
                ])
                return
            }

            guard let httpResponse = response as? HTTPURLResponse else {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": "Webhook request returned no HTTP response."
                ])
                return
            }

            if (200...299).contains(httpResponse.statusCode) {
                self.complete(context: context, payload: [
                    "ok": true,
                    "violationType": violationType,
                    "statusCode": httpResponse.statusCode
                ])
            } else {
                self.complete(context: context, payload: [
                    "ok": false,
                    "error": "Notification endpoint returned HTTP \(httpResponse.statusCode).",
                    "statusCode": httpResponse.statusCode
                ])
            }
        }.resume()
    }

    private func loadWebhookURL() -> String? {
        UserDefaults(suiteName: Self.appGroupIdentifier)?.string(forKey: Self.webhookURLDefaultsKey)
    }

    private func loadProfileName() -> String? {
        UserDefaults(suiteName: Self.appGroupIdentifier)?.string(forKey: Self.profileNameDefaultsKey)
    }

    private func loadHideYouTubeShorts() -> Bool {
        let defaults = UserDefaults(suiteName: Self.appGroupIdentifier)
        guard defaults?.object(forKey: Self.hideYouTubeShortsDefaultsKey) != nil else {
            return true
        }

        return defaults?.bool(forKey: Self.hideYouTubeShortsDefaultsKey) ?? true
    }

    private func loadHideInstagramReels() -> Bool {
        let defaults = UserDefaults(suiteName: Self.appGroupIdentifier)
        guard defaults?.object(forKey: Self.hideInstagramReelsDefaultsKey) != nil else {
            return true
        }

        return defaults?.bool(forKey: Self.hideInstagramReelsDefaultsKey) ?? true
    }

    private func saveWebhookURL(_ webhookURLString: String) {
        let normalizedWebhookURL: String
        switch NotificationEndpointValidator.validate(webhookURLString) {
        case .success(let endpoint):
            normalizedWebhookURL = endpoint.url.absoluteString
        case .failure:
            normalizedWebhookURL = webhookURLString
        }

        UserDefaults(suiteName: Self.appGroupIdentifier)?.set(normalizedWebhookURL, forKey: Self.webhookURLDefaultsKey)
    }

    private func appendDebugLog(_ entry: [String: Any]) {
        let defaults = UserDefaults(suiteName: Self.appGroupIdentifier)
        var entries = defaults?.array(forKey: Self.extensionDebugLogDefaultsKey) as? [[String: Any]] ?? []
        entries.append(entry)
        if entries.count > Self.extensionDebugLogLimit {
            entries.removeFirst(entries.count - Self.extensionDebugLogLimit)
        }
        defaults?.set(entries, forKey: Self.extensionDebugLogDefaultsKey)
    }

    private func saveDashboardSnapshot(_ snapshot: [String: Any]) {
        UserDefaults(suiteName: Self.appGroupIdentifier)?.set(snapshot, forKey: Self.dashboardSnapshotDefaultsKey)
    }

    private func clearDashboardSnapshot() {
        UserDefaults(suiteName: Self.appGroupIdentifier)?.removeObject(forKey: Self.dashboardSnapshotDefaultsKey)
    }

    private func makeTrackingResetToken() -> String? {
        let bundle = Bundle.main
        let bundleIdentifier = bundle.bundleIdentifier ?? "unknown-bundle"
        let shortVersion = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        let buildVersion = bundle.object(forInfoDictionaryKey: kCFBundleVersionKey as String) as? String ?? "0"

        guard let executableFingerprint = self.fileFingerprint(for: bundle.executableURL) else {
            return nil
        }

        let bundleFingerprint = self.fileFingerprint(for: bundle.bundleURL) ?? "missing-bundle-fingerprint"
        return [
            bundleIdentifier,
            shortVersion,
            buildVersion,
            executableFingerprint,
            bundleFingerprint
        ].joined(separator: "|")
    }

    private func fileFingerprint(for url: URL?) -> String? {
        guard let url else {
            return nil
        }

        let resourceValues = try? url.resourceValues(forKeys: [
            .contentModificationDateKey,
            .fileSizeKey
        ])
        let modificationTimestamp = resourceValues?.contentModificationDate?.timeIntervalSince1970 ?? 0
        let fileSize = resourceValues?.fileSize ?? 0
        return "\(fileSize):\(String(format: "%.6f", modificationTimestamp))"
    }

    private func complete(context: NSExtensionContext, payload: [String: Any]) {
        let response = NSExtensionItem()
        if #available(iOS 15.0, macOS 11.0, *) {
            response.userInfo = [SFExtensionMessageKey: payload]
        } else {
            response.userInfo = ["message": payload]
        }

        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}

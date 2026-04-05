import UIKit
import WebKit

class ViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private static let appGroupIdentifier = "group.com.example.phoneproductivity"
    private static let profileNameDefaultsKey = "profileName"
    private static let webhookURLDefaultsKey = "discordWebhookURL"
    private static let hideYouTubeShortsDefaultsKey = "hideYouTubeShorts"
    private static let hideInstagramReelsDefaultsKey = "hideInstagramReels"
    private static let dashboardSnapshotDefaultsKey = "dashboardSnapshot"
    private static let extensionDebugLogDefaultsKey = "extensionDebugLog"

    @IBOutlet var webView: WKWebView!
    private let refreshControl = UIRefreshControl()
    private var sharedStateRefreshTimer: Timer?
    private var lastAppStateFingerprint: String?

    override func viewDidLoad() {
        super.viewDidLoad()

        self.webView.configuration.userContentController.add(self, name: "controller")
        self.webView.navigationDelegate = self
        self.webView.scrollView.alwaysBounceVertical = true
        self.refreshControl.addTarget(self, action: #selector(self.handlePullToRefresh), for: .valueChanged)
        self.webView.scrollView.refreshControl = self.refreshControl
        self.loadAppShell()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        self.pushAppState(force: true)
        self.startSharedStateRefreshTimer()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        self.stopSharedStateRefreshTimer()
    }

    deinit {
        self.stopSharedStateRefreshTimer()
        self.webView.configuration.userContentController.removeScriptMessageHandler(forName: "controller")
    }

    @objc private func handlePullToRefresh() {
        self.loadAppShell()
    }

    private func loadAppShell() {
        guard let mainURL = Bundle.main.url(forResource: "Main", withExtension: "html"),
              Bundle.main.resourceURL != nil else {
            self.refreshControl.endRefreshing()
            self.pushStatus(kind: "error", message: "App shell failed to load.")
            return
        }

        do {
            let html = try String(contentsOf: mainURL, encoding: .utf8)
            let renderedHTML = self.renderAppShellHTML(html)
            self.webView.loadHTMLString(renderedHTML, baseURL: mainURL.deletingLastPathComponent())
        } catch {
            self.refreshControl.endRefreshing()
            self.pushStatus(kind: "error", message: "App shell failed to load.")
        }
    }

    private func renderAppShellHTML(_ html: String) -> String {
        let assetVersionToken = self.appAssetVersionToken()
        let stylesheet = self.loadBundledTextResource(named: "Style", withExtension: "css") ?? ""
        let script = self.loadBundledTextResource(named: "App", withExtension: "js") ?? ""
        let inlineStylesheet = stylesheet.replacingOccurrences(of: "</style>", with: "<\\/style>")
        let inlineScript = script.replacingOccurrences(of: "</script>", with: "<\\/script>")
        let bootScript = "window.__PHONE_PRODUCTIVITY_BUILD_TOKEN__ = \(self.makeJavaScriptStringLiteral(assetVersionToken));"

        return html
            .replacingOccurrences(
                of: "default-src 'self'",
                with: "default-src 'self' 'unsafe-inline' data:"
            )
            .replacingOccurrences(
                of: "<link rel=\"stylesheet\" href=\"../Style.css\">",
                with: "<meta name=\"app-build-token\" content=\"\(assetVersionToken)\">\n    <style>\n\(inlineStylesheet)\n    </style>"
            )
            .replacingOccurrences(
                of: "<script src=\"../App.js\"></script>",
                with: "<script>\n\(bootScript)\n    </script>\n    <script>\n\(inlineScript)\n    </script>"
            )
    }

    private func appAssetVersionToken() -> String {
        let assetURLs = [
            Bundle.main.url(forResource: "Main", withExtension: "html"),
            Bundle.main.url(forResource: "Style", withExtension: "css"),
            Bundle.main.url(forResource: "App", withExtension: "js")
        ].compactMap { $0 }

        let parts = assetURLs.compactMap { url -> String? in
            guard let resourceValues = try? url.resourceValues(forKeys: [
                .contentModificationDateKey,
                .fileSizeKey
            ]) else {
                return nil
            }

            let modifiedAt = Int(resourceValues.contentModificationDate?.timeIntervalSince1970 ?? 0)
            let fileSize = resourceValues.fileSize ?? 0
            return "\(url.lastPathComponent)-\(fileSize)-\(modifiedAt)"
        }

        if parts.isEmpty {
            return "bundle-\(Int(Date().timeIntervalSince1970))"
        }

        return parts.joined(separator: "_")
    }

    private func loadBundledTextResource(named name: String, withExtension fileExtension: String) -> String? {
        guard let url = Bundle.main.url(forResource: name, withExtension: fileExtension) else {
            return nil
        }

        return try? String(contentsOf: url, encoding: .utf8)
    }

    private func makeJavaScriptStringLiteral(_ value: String) -> String {
        let escapedValue = value
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
            .replacingOccurrences(of: "\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "\\r")
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")

        return "\"\(escapedValue)\""
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "controller" else { return }
        guard let payload = message.body as? [String: Any] else {
            self.pushStatus(kind: "error", message: "Invalid native message payload.")
            return
        }

        let command = payload["command"] as? String ?? ""
        switch command {
        case "getAppState":
            self.pushAppState(force: true)
        case "getWebhookConfig":
            self.pushWebhookConfig()
        case "getExtensionDebugLog":
            self.pushExtensionDebugLog()
        case "clearExtensionDebugLog":
            self.clearExtensionDebugLog()
        case "saveAppSettings":
            let hideYouTubeShorts = payload["hideYouTubeShorts"] as? Bool
            let hideInstagramReels = payload["hideInstagramReels"] as? Bool
            let profileName = (payload["profileName"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let webhookURLString = (payload["webhookURL"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            self.saveHideYouTubeShorts(hideYouTubeShorts)
            self.saveHideInstagramReels(hideInstagramReels)
            self.saveProfileName(profileName)
            self.saveWebhookURL(webhookURLString)
            self.pushAppState()
        case "saveWebhookConfig":
            let webhookURLString = (payload["webhookURL"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            self.saveWebhookURL(webhookURLString)
            self.pushWebhookConfig()
            self.pushAppState()
        case "sendTestWebhook":
            let webhookURLString = (payload["webhookURL"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            self.sendTestWebhook(webhookURLString: webhookURLString)
        default:
            self.pushStatus(kind: "error", message: "Unknown command: \(command)")
        }
    }

    private func sendTestWebhook(webhookURLString: String) {
        let normalizedWebhookURL = webhookURLString.isEmpty ? self.loadWebhookURL() : webhookURLString

        guard let normalizedWebhookURL, !normalizedWebhookURL.isEmpty else {
            self.pushStatus(kind: "error", message: "Paste a Discord webhook, relay, or backend URL first.")
            return
        }

        let validationResult = NotificationEndpointValidator.validate(normalizedWebhookURL)
        guard case .success(let endpoint) = validationResult else {
            if case .failure(let error) = validationResult {
                self.pushStatus(kind: "error", message: error.message)
            }
            return
        }

        self.saveWebhookURL(endpoint.url.absoluteString)
        self.pushAppState()
        self.pushStatus(kind: "pending", message: "Sending test webhook...")
        let configuredProfileName = self.loadProfileName()?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let profileNameSuffix = configuredProfileName.isEmpty ? "" : " for \(configuredProfileName)"

        self.sendDiscordWebhook(
            url: endpoint.url,
            username: ViolationNotificationFormatter.botDisplayName,
            content: "\(ViolationNotificationFormatter.botDisplayName) test webhook\(profileNameSuffix) from iPhone app at \(ISO8601DateFormatter().string(from: Date()))"
        ) { [weak self] errorMessage in
            guard let self else { return }

            if let errorMessage {
                self.pushStatus(kind: "error", message: errorMessage)
            } else {
                self.pushStatus(kind: "success", message: "Notification delivered. Check the relay log or Discord.")
            }
        }
    }

    private func sharedDefaults() -> UserDefaults? {
        UserDefaults(suiteName: Self.appGroupIdentifier)
    }

    private func loadWebhookURL() -> String? {
        self.sharedDefaults()?.string(forKey: Self.webhookURLDefaultsKey)
    }

    private func loadProfileName() -> String? {
        self.sharedDefaults()?.string(forKey: Self.profileNameDefaultsKey)
    }

    private func loadHideYouTubeShorts() -> Bool {
        guard let defaults = self.sharedDefaults(),
              defaults.object(forKey: Self.hideYouTubeShortsDefaultsKey) != nil else {
            return true
        }

        return defaults.bool(forKey: Self.hideYouTubeShortsDefaultsKey)
    }

    private func loadHideInstagramReels() -> Bool {
        guard let defaults = self.sharedDefaults(),
              defaults.object(forKey: Self.hideInstagramReelsDefaultsKey) != nil else {
            return true
        }

        return defaults.bool(forKey: Self.hideInstagramReelsDefaultsKey)
    }

    private func loadDashboardSnapshot() -> [String: Any] {
        self.sharedDefaults()?.dictionary(forKey: Self.dashboardSnapshotDefaultsKey) ?? [:]
    }

    private func saveWebhookURL(_ webhookURLString: String) {
        let trimmedWebhookURL = webhookURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedWebhookURL: String
        switch NotificationEndpointValidator.validate(trimmedWebhookURL) {
        case .success(let endpoint):
            normalizedWebhookURL = endpoint.url.absoluteString
        case .failure:
            normalizedWebhookURL = trimmedWebhookURL
        }

        self.sharedDefaults()?.set(normalizedWebhookURL, forKey: Self.webhookURLDefaultsKey)
    }

    private func saveProfileName(_ profileName: String) {
        self.sharedDefaults()?.set(
            profileName.trimmingCharacters(in: .whitespacesAndNewlines),
            forKey: Self.profileNameDefaultsKey
        )
    }

    private func saveHideYouTubeShorts(_ hideYouTubeShorts: Bool?) {
        guard let hideYouTubeShorts else { return }
        self.sharedDefaults()?.set(hideYouTubeShorts, forKey: Self.hideYouTubeShortsDefaultsKey)
    }

    private func saveHideInstagramReels(_ hideInstagramReels: Bool?) {
        guard let hideInstagramReels else { return }
        self.sharedDefaults()?.set(hideInstagramReels, forKey: Self.hideInstagramReelsDefaultsKey)
    }

    private func loadExtensionDebugLog() -> [[String: Any]] {
        self.sharedDefaults()?.array(forKey: Self.extensionDebugLogDefaultsKey) as? [[String: Any]] ?? []
    }

    private func clearExtensionDebugLog() {
        self.sharedDefaults()?.removeObject(forKey: Self.extensionDebugLogDefaultsKey)
        self.pushExtensionDebugLog()
    }

    private func appStatePayload() -> [String: Any] {
        [
            "profileName": self.loadProfileName() ?? "",
            "webhookURL": self.loadWebhookURL() ?? "",
            "hideYouTubeShorts": self.loadHideYouTubeShorts(),
            "hideInstagramReels": self.loadHideInstagramReels(),
            "dashboardSnapshot": self.loadDashboardSnapshot()
        ]
    }

    private func payloadFingerprint(_ payload: [String: Any]) -> String? {
        guard
            let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]),
            let fingerprint = String(data: data, encoding: .utf8)
        else {
            return nil
        }

        return fingerprint
    }

    private func pushAppState(force: Bool = false) {
        let payload = self.appStatePayload()
        let fingerprint = self.payloadFingerprint(payload)
        if force == false, fingerprint == self.lastAppStateFingerprint {
            return
        }

        self.lastAppStateFingerprint = fingerprint
        self.evaluateJavaScript(functionName: "appLoadState", payload: payload)
    }

    private func startSharedStateRefreshTimer() {
        guard self.sharedStateRefreshTimer == nil else { return }

        let timer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            self?.pushAppState()
        }
        RunLoop.main.add(timer, forMode: .common)
        self.sharedStateRefreshTimer = timer
    }

    private func stopSharedStateRefreshTimer() {
        self.sharedStateRefreshTimer?.invalidate()
        self.sharedStateRefreshTimer = nil
    }

    private func pushWebhookConfig() {
        let payload: [String: String] = [
            "webhookURL": self.loadWebhookURL() ?? ""
        ]
        self.evaluateJavaScript(functionName: "appLoadConfig", payload: payload)
    }

    private func pushExtensionDebugLog() {
        let payload: [String: Any] = [
            "entries": self.loadExtensionDebugLog()
        ]
        self.evaluateJavaScript(functionName: "appLoadExtensionDebug", payload: payload)
    }

    private func sendDiscordWebhook(url: URL, username: String, content: String, completion: @escaping (String?) -> Void) {
        Task {
            let errorMessage = await WebhookClient.send(
                url: url,
                username: username,
                content: content
            )
            completion(errorMessage)
        }
    }

    private func pushStatus(kind: String, message: String) {
        let payload: [String: String] = [
            "kind": kind,
            "message": message
        ]

        self.evaluateJavaScript(functionName: "appSetStatus", payload: payload)
    }

    private func evaluateJavaScript(functionName: String, payload: [String: Any]) {
        guard
            let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
            let payloadString = String(data: data, encoding: .utf8)
        else {
            return
        }

        let script = "window.\(functionName) && window.\(functionName)(\(payloadString));"
        DispatchQueue.main.async {
            self.webView.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        self.refreshControl.endRefreshing()
        self.pushAppState(force: true)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        self.refreshControl.endRefreshing()
        self.pushStatus(kind: "error", message: "Reload failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        self.refreshControl.endRefreshing()
        self.pushStatus(kind: "error", message: "Reload failed: \(error.localizedDescription)")
    }
}

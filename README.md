# Phone Productivity

Local-first iPhone Safari Web Extension packaged in a thin iOS app. The extension does the page work; the app mostly handles local configuration and shared storage.

The repository is named `Phone Productivity`. The current app and extension display name in Xcode is `ThinkTwice`.

## What It Does

- injects into `youtube.com`, `www.youtube.com`, `m.youtube.com`, `instagram.com`, and `www.instagram.com`
- hides distracting short-form surfaces in mobile Safari
- tracks daily usage and short-form violations
- shows an interstitial warning before a violation becomes actionable
- sends Discord webhook notifications only after the user continues anyway
- can forward notifications to Discord directly or through a local relay/backend endpoint

This repository is optimized for local deployment and real-device testing, not App Store distribution.

## Public Repo Notes

- No real webhook URLs or credentials are committed.
- Xcode user-state files and local config files are ignored.
- Bundle identifiers and app-group identifiers use neutral placeholder values.
- Content-script debug tooling is opt-in for tests and manual local inspection.

## Local Setup

1. Run `npm install` in the repo root for the JS test dependencies.
2. Open `PhoneProductivity/PhoneProductivity.xcodeproj` in Xcode.
3. Replace the placeholder bundle IDs and app-group IDs with your own values before signing for a real device.
4. Build and install the app, then enable the Safari extension on the target sites.
5. Configure a Discord webhook or a local relay endpoint from the app UI if you want notification delivery.

## Debugging

Automated tests explicitly enable the content-script debug surface.

For manual Safari inspection, add the `yt-ext-debug=1` query parameter to a supported page URL before reloading.

Examples:

- `https://m.youtube.com/?yt-ext-debug=1`
- `https://m.youtube.com/watch?v=abc123&yt-ext-debug=1`

## Verification

- `./scripts/check-fast.sh`
- `./scripts/check-all.sh`

`check:fast` runs the automated JS and Swift test coverage. `check:all` also runs the mocked smoke flow and iOS build smoke checks.

# AGENTS.md

## Goal

Build an iPhone Safari Web Extension, packaged in an iOS app, that changes the experience of visiting YouTube in Safari.

## Repo rules

- Use a Safari Web Extension, not a separate YouTube client.
- Optimize for local/private deployment and real-device testing.
- Discuss architecture changes before broadening scope.
- Treat `Docs/next-stage.md` as the source of truth for violation thresholds, retrigger rules, and handling semantics.

## Architecture preferences

- Keep the iOS app thin unless native functionality is clearly needed.
- Target `youtube.com`, `www.youtube.com`, and `m.youtube.com`.
- Prefer narrow, explicit surface hides over broad filtering.
- Prefer simple, observable implementations over hidden complexity.
- Prefer temporary debug hooks over premature abstraction when proving new behavior.

## Testing policy

- Prefer automated testing wherever practical.
- Prefer real iPhone Safari validation early.
- Treat simulator and desktop checks as partial confidence only.
- Do not consider a milestone complete without manual real-device validation.

## Automation-first testing

- Treat `PhoneProductivity/PhoneProductivity Extension/Resources/content.js` as the content-script source of truth.
- Before manual Safari/iPhone validation, run the fastest available automated checks.
- When changing YouTube DOM behavior, add or update a fixture-based automated test first.
- Prefer mocked runtime/storage/fetch tests over live network calls during normal iteration.
- Never require real third-party credentials for automated tests.
- Reserve real-iPhone Safari checks for milestone gates and selector confirmation after automated checks pass.
- If a change is hard to verify automatically, add a narrow debug hook before adding manual steps.

## Secrets and config

- Never commit real webhook URLs, API keys, or phone numbers.
- Store local-only config in ignored development files.
- Assume any secret bundled client-side is recoverable and not truly secret.

## Change rules

- Keep changes incremental.
- Keep permissions narrow.
- Avoid premature distribution/App Store work.
- Avoid broadening scope before the current milestone is proven.
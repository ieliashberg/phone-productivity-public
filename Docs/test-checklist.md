# Real iPhone Test Checklist — Current Stage

## Purpose

Use this checklist to validate the current stage on a physical iPhone in Safari.

This stage is concerned with:

- app installs on iPhone,
- Safari Web Extension can be enabled,
- extension injects into YouTube in Safari,
- a visible debug marker confirms injection,
- daily YouTube time is tracked correctly,
- daily Shorts count is tracked correctly,
- the `m.youtube.com` bottom-nav Shorts tab is hidden,
- rerender/navigation does not permanently undo the hide,
- a warning/interstitial appears when a violation threshold is crossed,
- backing out does not notify,
- continuing after warning triggers notification,
- and Discord webhook delivery works as the primary notification path.

---

## Preconditions

- App is installed from Xcode on the iPhone.
- Safari Web Extension appears in iPhone Safari extension settings.
- Debug mode is enabled for the current validation pass by loading a supported page with `?yt-ext-debug=1`.
- A Discord webhook URL is configured and reachable.
- There is a way to inspect or log current local tracking state.
- If needed, test mode can shorten time thresholds to make real-device validation faster.

---

## Hosts to check

Test these hosts:

- `https://youtube.com`
- `https://www.youtube.com`
- `https://m.youtube.com`

Current-stage exit only requires successful injection on at least one host, but host differences should still be observed and recorded.

---

## Manual validation steps

### 1. Baseline: installed but extension disabled

- Confirm the app is installed.
- Leave the extension disabled.
- Open YouTube in Safari.

Expected:
- no page marker,
- no hiding behavior,
- no extension-related logs visible through Safari inspection.

Interpretation:
- confirms the baseline “extension inactive” behavior.

---

### 2. Baseline: extension enabled but no site access

- Enable the extension.
- Do not grant website access to YouTube.
- Open YouTube in Safari.

Expected:
- same result as above:
  - no marker,
  - no hiding behavior.

Interpretation:
- helps distinguish permission/site-access issues from code/selector issues.

---

### 3. Injection check: extension enabled with site access

- Enable the extension.
- Grant access to the target YouTube site.
- Append `?yt-ext-debug=1` to the test URL before reloading.
- Open each target host in Safari.

Expected:
- temporary debug marker appears,
- debug logs show hostname and injection success,
- selector diagnostics run.

Interpretation:
- marker present = injection succeeded,
- marker absent = treat as install/permissions/site-access/host issue first.

---

### 4. Surface hide check

- On `m.youtube.com`, confirm the bottom-nav Shorts tab is hidden.

Expected:
- Shorts tab is hidden,
- logs indicate whether the target surface was found and hidden.

Interpretation:
- marker present + no hide = likely selector/DOM issue,
- marker absent = likely injection/permissions issue.

---

### 5. Client-side navigation / rerender check

- While staying inside YouTube in Safari, navigate without fully restarting Safari.
- Examples:
  - open a video,
  - go back,
  - switch tabs within YouTube,
  - return to the home feed.

Expected:
- marker remains or reappears appropriately,
- Shorts tab stays hidden or is re-hidden after rerender/navigation.

Interpretation:
- hide works initially but fails later = rerender/client-side navigation issue.

---

### 6. Daily time tracking check

- Use YouTube across more than one session on the same local day.
- Example:
  - watch for a short period,
  - leave Safari,
  - later reopen Safari,
  - continue watching.

Expected:
- total daily YouTube time accumulates correctly across sessions,
- logs/debug state reflect the updated total,
- time is not reset until the next local day.

Interpretation:
- confirms daily cumulative tracking rather than per-session-only tracking.

---

### 7. Shorts counting check

- Watch Shorts on the same local day and confirm the count increases correctly.

Expected:
- daily Shorts count increments correctly,
- debug state/logs show the current Shorts count,
- the count persists across Safari closes/reopens on the same day.

Interpretation:
- confirms direct violation tracking is being recorded locally.

---

### 8. First Shorts trigger check

- Trigger Shorts usage until the first Shorts threshold is crossed.

Expected:
- a warning/interstitial appears at Shorts count `1`,
- local state shows an active Shorts warning,
- no notification is sent yet.

Interpretation:
- confirms the first Shorts threshold is `1`, and threshold crossing alone does not immediately notify.

---

### 9. Pending Shorts warning launch behavior check

- With a pending Shorts warning already active, open a normal non-Shorts YouTube page.
- Then open a Shorts page.

Expected:
- the pending Shorts warning does not immediately appear on the non-Shorts page,
- the same pending Shorts warning does appear when a Shorts page is opened,
- time-based warnings may still appear immediately on non-Shorts YouTube launch.

Interpretation:
- confirms that Shorts warnings are contextual to trying to watch another Short, while time warnings may surface immediately.

---

### 10. Shorts retrigger check

- After the first Shorts threshold has been crossed, continue watching more Shorts.

Expected:
- if the user chose **Continue Anyway** on the first Shorts warning, the next Shorts trigger does not occur until Shorts count `11`,
- if tested further, the next one after that occurs at `21`.

Interpretation:
- confirms the retrigger spacing is `+10 Shorts` after each explicit continue action.

---

### 11. First time trigger check

- Accumulate YouTube usage until the first time threshold is crossed.

Expected:
- a warning/interstitial appears at `30 minutes` total daily usage,
- local state shows an active time warning,
- no notification is sent yet.

Interpretation:
- confirms the first time threshold is `30 minutes`, and threshold crossing alone does not immediately notify.

---

### 12. Time retrigger check

- After the first time threshold has been crossed, continue using YouTube.

Expected:
- the next time trigger does not occur until `45 minutes` total daily usage,
- if tested further, the next one after that occurs at `60 minutes`.

Interpretation:
- confirms the retrigger spacing is `+15 minutes`.

---

### 13. Back-out path check

- After a warning/interstitial appears, stop, leave, or back out instead of continuing.

Expected:
- no notification is sent,
- local state reflects that the threshold was crossed and warning was shown,
- if more than one warning reason is active, the warning message mentions all active warning reasons,
- the system does not treat the warning alone as a fully actionable violation.

Interpretation:
- confirms the system distinguishes between warning and actual continuation.

---

### 14. Continue path check

- After a warning/interstitial appears, explicitly continue anyway.

Expected:
- exactly one notification is sent through the active transport,
- if more than one warning reason is active, the warning message mentions all active warning reasons before continue is chosen,
- local state records the active warning and notification result,
- duplicate sends do not occur for the same single violation event.

Interpretation:
- confirms actionable violation handling and deduplicated notification behavior.

---

### 15. Primary notification check: Discord webhook

- Trigger the manual test notification action or the smallest available notification debug path.
- Use the real Discord webhook route.

Expected:
- local logs show send start and send result,
- Discord response indicates success,
- Discord receives exactly one obvious test message.

Interpretation:
- confirms webhook transport/config/network path independently of extension injection.

---

## Failure classification

### No marker, no hide
Likely:
- extension disabled,
- no site access,
- wrong host,
- or injection did not run.

### Marker present, no hide
Likely:
- selector/DOM mismatch.

### Hide works on first load, then breaks later
Likely:
- rerender/client-side navigation handling issue.

### Daily time does not accumulate across sessions
Likely:
- persistence or session-resume tracking issue.

### Shorts count does not persist correctly
Likely:
- direct violation tracking or persistence issue.

### Trigger occurs too early or too late
Likely:
- threshold or retrigger logic bug.

### Warning appears, but no distinction between back-out and continue
Likely:
- warning/handling state-machine issue.

### Discord webhook test fails, but injection/hide works
Likely:
- webhook config,
- network,
- or request formatting issue.

---

## Evidence to capture

Record the following for each real-device run:

- host tested
- whether extension was enabled
- whether site access was granted
- whether marker appeared
- whether Shorts tab was hidden
- whether rerender kept the hide working
- current daily YouTube seconds
- current daily Shorts count
- whether first Shorts trigger occurred at `1`
- whether later Shorts trigger occurred at `11`, if tested
- whether first time trigger occurred at `30 minutes`
- whether later time trigger occurred at `45 minutes`, if tested
- whether warning/interstitial appeared
- whether the warning/interstitial mentioned every active warning reason
- whether user backed out or continued
- whether warning state was recorded
- whether Discord webhook test succeeded
- relevant `[yt-ext]` log lines
- relevant notification-path logs
- screenshot if behavior is wrong

This evidence should be used when reporting failures back to Codex.

---

## What Codex can verify directly

- repo structure and file presence
- manifest/resource wiring consistency
- hostname coverage in config
- logging/diagnostic code paths exist
- automated checks and build commands that run locally
- mocked notification transport paths
- threshold/retrigger logic
- daily tracking logic

---

## What desktop/simulator tooling can partially verify

- Xcode project builds
- extension resources are bundled
- log output shape
- some DOM logic against fixtures or desktop pages
- mocked webhook transport behavior
- daily state transitions under simulated inputs

---

## What must be tested on a real iPhone in Safari

- extension enablement flow on device
- site access behavior on device
- real injection into iPhone Safari
- real mobile YouTube DOM behavior
- real rerender/navigation behavior
- real daily tracking behavior across actual sessions
- real warning/interstitial behavior on device
- real Discord webhook delivery path

---

## Exit criteria for the current stage

The current stage is complete when all of the following are true:

- extension can be enabled on a real iPhone
- at least one YouTube host injects successfully with a visible debug marker
- the `m.youtube.com` bottom-nav Shorts tab is hidden on device
- client-side navigation does not permanently undo the hide
- daily YouTube time accumulates correctly across sessions on the same day
- daily Shorts count is tracked correctly
- the first Shorts trigger occurs at `1`
- the next Shorts trigger occurs only after `10` additional Shorts if the user continued anyway
- the first time trigger occurs at `30 minutes`
- the next time trigger occurs only after `15` additional minutes
- if more than one warning reason is active, the warning/interstitial mentions all active warning reasons
- backing out after warning does not send a notification
- continuing after warning sends exactly one notification
- one real Discord webhook test succeeds

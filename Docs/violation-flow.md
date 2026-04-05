# Violation Flow

## Purpose

This document is the source of truth for the warning / back-out / continue flow for the current stage.

It exists separately from [next-stage.md](./next-stage.md) so the stage requirements and the detailed state-machine documentation do not live in the same long file.

---

## Trigger rules

### Shorts-based violation

- The first Shorts warning appears when the user watches their `1st` Short of the local day.
- If the user chooses **Continue Anyway** on that first **Shorts-only** warning, no notification is sent and the next Shorts warning appears after `10` additional Shorts.
- Later Shorts continue actions send one notification and then move to the next `10`-Short step.
- Shorts trigger counts are therefore:

`1, 11, 21, 31, ...`

### Time-based violation

- The first time-based warning appears when daily YouTube usage reaches `30 minutes`.
- If the user chooses **Continue Anyway**, the next time-based warning appears after `15` additional minutes.
- Time trigger points are therefore:

`30, 45, 60, 75, ... minutes`

---

## Combined warning rule

- More than one warning reason may be active at once.
- If both Shorts and time-based reasons are active, the warning/interstitial must mention every active warning reason in the UI message.
- The implementation may persist a single combined active warning object as long as it can represent all active warning reasons.

---

## Handling rules

- Crossing a threshold does not immediately send a notification.
- Threshold checks run on each relevant tracking update.
- A newly crossed threshold creates or updates the active warning state.
- Time-based warnings may be shown immediately when YouTube is opened.
- Shorts-based warnings are shown only when the user is on a Shorts page or otherwise trying to watch another Short.
- If the user backs out, no notification is sent, the presented warning reasons are cleared, and current thresholds stay unchanged.
- If the user continues anyway on the first **Shorts-only** warning, no notification is sent.
- Otherwise, if the user continues anyway, one notification is sent for the presented warning reasons.
- After a successful continue action, Shorts thresholds advance by `10` if Shorts was part of the presented warning.
- After a successful continue action, time thresholds advance by `15 minutes` if time was part of the presented warning.
- After handling, the presented warning reasons are cleared and tracking resumes. Hidden reasons may remain pending until they become relevant on a later page.

### Relevant tracking updates

- Time-based checks run whenever daily watch time is synchronized or incremented.
- Shorts-based checks run whenever a newly detected Short is counted.
- The system should react to the update that newly crosses the threshold, rather than repeatedly re-triggering from a generic over-limit state.

---

## Mermaid Flow

```mermaid
flowchart TD
  A["Relevant tracking update occurs"] --> B["Update daily counters"]
  B --> C{"Newly crossed next Shorts trigger?"}
  B --> D{"Newly crossed next time trigger?"}

  C -- Yes --> E["Add Shorts reason to active warning"]
  D -- Yes --> F["Add time reason to active warning"]
  C -- No --> G["Keep tracking"]
  D -- No --> G

  E --> H{"Active warning present?"}
  F --> H
  H -- Yes --> I{"Any active warning reason is relevant on this page?"}
  I -- Yes --> J["Show warning screen for relevant reasons"]
  I -- No --> G
  J --> K["UI message lists every relevant active warning reason"]
  K --> L{"Back Out or Continue Anyway?"}

  L -- Back Out --> M["Clear only the presented warning reasons"]
  M --> N["Keep current trigger thresholds unchanged"]
  N --> G

  L -- Continue Anyway --> O{"First Shorts-only warning?"}
  O -- Yes --> P["Skip notification and grant local pass"]
  O -- No --> Q["Send one notification for the presented warning reasons"]
  P --> R{"Did presented warning include Shorts?"}
  Q --> R
  Q --> S{"Did presented warning include time?"}
  R -- Yes --> T["Advance next Shorts trigger by 10"]
  R -- No --> U["Leave Shorts trigger unchanged"]
  S -- Yes --> V["Advance next time trigger by 15 minutes"]
  S -- No --> W["Leave time trigger unchanged"]
  T --> X["Clear the presented warning reasons and resume tracking"]
  U --> X
  V --> X
  W --> X
```

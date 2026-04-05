# Dashboard Architecture

This project uses a simple hybrid model:

- **Extension raw tracking state** is the source of truth for usage and violation data.
- **Native messaging** is used for actions/events, such as pushing snapshot updates.
- **App Group shared storage** holds a small derived dashboard snapshot for the native app.
- **The iOS app** reads that snapshot and renders the dashboard UI.

## Storage Buckets

Think of the local storage model as three buckets:

1. **Current-day tracking per platform**
2. **Per-platform recent history**
3. **Shared dashboard snapshot**

The first two buckets live in extension-local storage and are the authoritative record.
The third bucket lives in shared app storage and exists only to support the native dashboard UI.

### Bucket 1: Current-day tracking per platform

There should be one current-day tracking record for each supported platform, such as YouTube or Instagram.

This bucket is the live working state for the current local calendar day. It stores values such as:

- the local `dayKey`
- total usage time for that platform today
- total short-form views for that platform today
- dedupe keys for short-form items already counted
- the next warning thresholds
- the currently active warning state
- the last-notified warning key

This bucket answers questions like:

- How many Shorts were watched on YouTube today?
- How much time was spent on Instagram today?
- What threshold should trigger next for this platform?

Platform identity should come from the bucket namespace itself. In practice, the storage key tells us whether the record belongs to YouTube, Instagram, or another supported platform.

### Bucket 2: Per-platform recent history

There should also be one history bucket for each supported platform.

This bucket stores day-by-day summaries for a recent rolling window. Each day entry should contain only compact aggregate values, such as:

- total usage seconds for that day on that platform
- total short-form count for that day on that platform

This bucket answers questions like:

- How much time was spent on YouTube each day this week?
- How many Reels were watched on Instagram over recent days?

This is still raw extension-owned data, just stored in a historical form rather than as live in-progress state.

### Bucket 3: Shared dashboard snapshot

The dashboard snapshot is a derived projection for the native app.

It should contain only the data the app needs to render the dashboard efficiently, such as:

- aggregate totals across supported media platforms
- per-platform slices for the dashboard
- recent day-by-day chart data
- display-friendly platform labels
- lightweight metadata such as schema version and update timestamp

This bucket is not the source of truth. It is a cached, app-friendly summary built from the extension-owned tracking buckets.

## Ownership Rules

To keep the architecture simple and predictable:

- The extension owns tracking state and history.
- The extension should be the only layer that computes the dashboard projection.
- The iOS app should read the shared dashboard snapshot, not reconstruct tracking state itself.
- The dashboard snapshot should never become a second source of truth.

If there is ever disagreement between the raw tracking buckets and the dashboard snapshot, the raw tracking buckets win and the snapshot should be regenerated from them.

## High-level architecture

```mermaid
flowchart LR
  A["Safari page / content script"] --> B["Extension raw tracking state"]
  A --> C["Native messaging bridge"]
  C --> D["Native extension handler"]
  D --> E["Shared dashboard snapshot<br/>(App Group storage)"]
  F["iOS app"] --> E
  F --> G["Dashboard UI / WKWebView"]
  G --> F
```


## Detailed Implementation Flow

```mermaid
flowchart LR
  A["Safari page<br/>content.js"] -->|"track usage / violations"| B[("browser.storage.local<br/>raw tracking state")]
  A -->|"send dashboard snapshot update"| C["background.js"]
  A -->|"native-message fallback"| D["SafariWebExtensionHandler.swift"]
  C -->|"sendNativeMessage"| D
  D -->|"write snapshot"| E[("App Group UserDefaults<br/>dashboardSnapshot")]
  F["ViewController.swift"] -->|"read snapshot"| E
  F -->|"pass app state into dashboard"| G["App.js in WKWebView"]
  G -->|"request refresh / app state"| F
```

## Design notes
browser.storage.local should be treated as the raw tracking source of truth.
dashboardSnapshot should be treated as a derived shared view for the app.
The app should not treat the dashboard snapshot as the full raw state.
Snapshot updates should happen on meaningful changes, not necessarily every tiny event.
A small metadata layer like lastUpdatedAt or schemaVersion can make this more robust

## Sync Strategy

The preferred update model is event-driven, not continuous recomputation.

That means the dashboard snapshot should be refreshed when the underlying tracking state meaningfully changes, for example when:

- a short-form item is newly counted
- usage time is checkpointed
- stored tracking state is loaded or reset
- another event changes the values shown in the dashboard

This keeps the dashboard reasonably fresh without making the native app depend on a live round-trip to the Safari extension every time it renders.

## App Refresh Semantics

The native app should treat the shared dashboard snapshot as the latest known local summary.

Manual refresh from the dashboard UI can be a best-effort request for newer data, but correctness should not depend on the extension being immediately reachable at that moment. The default experience should still work by reading the latest stored snapshot and showing when it was last updated.

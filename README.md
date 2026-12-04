# Dylan's Skylander Vault

A fan-made, mobile-first collection tracker for Dylan's physical Skylanders collection. It is designed to work in current Chrome browsers on phones and Chromebooks and can continue loading from its offline cache after the first successful visit.

Published site: https://castlephotography-lab.github.io/Dylans-skylander-vault/

## Current state

- 603-entry research snapshot spanning the six main releases and Eon's Elite
- Figures and reposes, LightCores, Minis, traps, vehicles, Creation Crystals, trophies, magic/adventure items, Mystery Chests and CYOS items
- Stable IDs for every entry; all 32 prototype IDs are preserved so existing device-local statuses migrate without changes
- Standard and all-released-variant completion modes; chase variants are separated from standard completion
- Owned, Wanted and Unmarked statuses with search and game/type/status filters
- Touch-sized phone controls and responsive Chromebook layout
- Versioned JSON export; validated legacy/v2 import with merge, replace and one-step undo
- Device-local saving, offline app-shell/catalog caching and a retry queue for offline shared edits
- Password-free private device invites, editor/viewer roles and realtime cross-device updates (ready for one-time Supabase configuration)
- **The catalog is still being validated and must not yet be described as complete.**

## Catalog validation status

The current snapshot reconciles the Skylanders Character List release pages with the public Skylander NFC ID database:

- 603 entries listed
- 483 entries cross-checked against NFC character/variant IDs
- 113 entries currently supported by the release checklist source
- 7 disputed or unreleased entries held outside completion totals in the review queue
- Standard completion denominator: 521
- All released variants denominator: 596

Counts can differ across collector sources because of scope and classification. The tracker exposes its review state instead of treating a single external count as final.

## Data and privacy

Collection statuses remain in the browser's local storage under the original `dylans-skylander-vault-v1` key, so existing prototype statuses are preserved. Backups include statuses only—no account, device or personal information.

Shared sync is implemented with Supabase but intentionally stays in device-only mode until a project URL and browser-safe publishable key are configured. A private link connects each authorized device once, without any username, email or password. Editors can change the collection and viewers are read-only. Database Row Level Security—not the public webpage—enforces access. Offline editor changes stay queued on the device and retry after reconnection. See [`supabase/SETUP.md`](supabase/SETUP.md) for the one-time setup.

There is no private gift or secret-shopping feature in scope.

## Run locally

Serve the repository root with any local static web server, then open the displayed local URL. Opening `index.html` directly as a file will not load the separate catalog file in most browsers.

## Test

```text
npm test
```

The tests validate catalog IDs/classification/coverage gates, the legacy-to-v2 import/export path, and the live-sync retry queue. The project has no development package dependencies. Shared mode loads the official Supabase browser client from its documented CDN endpoint only after live sync has been configured.

## Research references

- https://skylanderscharacterlist.com/skylanders-checklist/
- https://skylanderscharacterlist.com/spyros-adventure-figures/
- https://skylanderscharacterlist.com/giants-figures/
- https://skylanderscharacterlist.com/swap-force-figures/
- https://skylanderscharacterlist.com/trap-team-figures/
- https://skylanderscharacterlist.com/superchargers-figures/
- https://skylanderscharacterlist.com/imaginators-figures/
- https://skylanderscharacterlist.com/eons-elite/
- https://github.com/Texthead1/Skylander-IDs
- https://www.portalcharacters.com/figures.html

Packs and bundles are treated as relationships between physical items and are not counted as additional collectibles.

## Visual polish and figure photos

Tap the small portal on any catalog card to add, replace, or remove a real figure photo. The app resizes it to a thumbnail on the device and uses the existing stable catalog ID to match it to the exact variant. The photos are stored separately in this browser (IndexedDB); they are not sent to Supabase or included in the collection backup. On a second device, add the photos separately. No third-party figure image pack is bundled.

Marking an item **Own** plays a brief portal ring, sparks, and a Collected label on that action only; it does not replay for sync updates or already-owned items. Reduced Motion suppresses it. The original chime is off by default and can be turned on or off under Vault settings.

For a local preview, serve the app on a separate origin (for example `http://127.0.0.1:8000`) with an empty sync configuration; don’t use a family invite in the preview.

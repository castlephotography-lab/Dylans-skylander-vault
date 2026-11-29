# Dylan's Skylander Vault

A fan-made mobile-first collection tracker for Dylan's physical Skylanders collection.

## Current state
- Working starter web app in `index.html` with 32 catalog entries
- Owned / Wanted / Unmarked statuses
- Search, game and status filters
- Device-local saving and JSON export/import
- **The catalog is not complete yet; do not interpret current completion percentages as franchise-wide completion.**
- Cloud sync and private gift planning are not implemented yet.

## Full-catalog acceptance criteria
- All six main game releases: Spyro's Adventure, Giants, SWAP Force, Trap Team, SuperChargers, Imaginators
- Every physical character release, including series reposes, LightCore, Giants, SWAP figures, Trap Masters, Minis, Senseis and Eon's Elite
- Every distinct physical variant: in-game, chase, promotional and regional releases, with explicit edition names
- Traps by element and mold; vehicles; Creation Crystals by mold and element; magic items, trophies and adventure/expansion pieces
- Stable distinct IDs for each release; canonical name, game, type, element, edition, variant class and source/reference
- Packs/bundles are relationships between physical items, not extra collectible items counted twice
- A review queue for uncertain or disputed releases
- Two completion modes: standard releases and all variants; category and game breakdowns
- Existing locally saved statuses must migrate without data loss as catalog grows
- Import/export versioning, validation and backups
- Later: authenticated shared collection with role-based permissions and private parent-only gift notes

## Research references
- https://skylanderscharacterlist.com/skylanders-checklist/
- https://skylanderscharacterlist.com/variants/
- https://www.pricecharting.com/console/skylanders?sort=name&view=table
- https://ids.chillax.dk/

Counts across sources differ because of scope and classification; no external count should be presented as the final verified inventory total until reconciled.

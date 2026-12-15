# Architecture

The implementation follows the October 26 GAM plan and the November 10 Cloudflare build plan in the sibling `art-sale-ever-growing-mono-contract-plan` directory. Workers Static Assets replaces the older Pages deployment detail.

## Boundaries

- `src/client`: React storefront, wallet adapter, Inventory, and buyer pages. Taquito/Beacon load on first connection rather than on initial browsing.
- `src/worker`: HTTP routes, sessions, artist actions, event catalog, and gated streaming.
- `src/chain`: lossless RPC decoding, views, and raw Micheline transaction builders. `parameter-schema.json` snapshots the compiled GAM parameter type for tests.
- `src/shared`: public data types, UTF-8 encoding, and exact tez/mutez conversion.
- `migrations`: D1 schema. `scripts`: local-only migration and sample-catalog commands.

Cloudflare configuration declares the Worker, assets, D1, two R2 buckets, session secret, and schedule. The public preview bucket is served through `/previews/{id}`; the originals bucket is never exposed as a public bucket. Native browser downloads are authorized streams from `/download/{id}/file`. The `/download/{id}` and `/download/collection/{id}` pages serve a public, non-cacheable storefront shell. Their authenticated JSON APIs supply protected details; the page presents sign-in, missing-license, unavailable-artwork, and service-error states with recovery actions. API errors retain their HTTP status and JSON format, and file streams still enforce authorization on every request.

## Trust and data

The chain owns canonical titles, prices, activity flags, file hashes, website references, licenses, membership, and reviews. The selected TzKT or RPC event reader supplies enumeration; the site stores ordered events and reconstructs its artist/website's catalog. D1 metadata adds long text, tags, replacement links, and display order. The display license is bundled from the plain-text Markdown file `public/terms.md`, shared by every artwork and collection, and linked from public metadata at `/terms`. The public page, checkout, and `/terms.md` download use this same source. Checkout requires acknowledgment of the shared terms and selected tier and rechecks the complete document before opening the wallet. GAM stores the purchased tier and quantity, not the terms text or this browser acknowledgment. Wording changes require rebuilding and deploying; retain published versions in version control for earlier sales. Legacy `site_license_terms` rows are ignored, and the Inventory terms editor and write endpoint have been removed. Promotional images have independent `promo_files` records and ordered `work_promo_files` associations; their bytes live in the public R2 bucket. Neither public metadata nor a session grants a license.

Each private request checks the configured RPC chain ID, reads a block level, and uses GAM views at that level. A listing license is sufficient; otherwise an owned collection must currently contain the work. The local membership mirror supplies candidates only. If it is missing a recent addition, access can be temporarily delayed; stale entries cannot grant removed membership. RPC unavailability returns a retryable error instead of serving a file.

Catalog synchronization is source-aware. TzKT reads up to five 200-event pages; RPC scans up to six consecutive blocks per invocation and decodes applied GAM events from operation receipts using each event’s Michelson type. Both stop taking new work after a 30-second budget, retain the two-block safety lag, and feed the same projection. RPC normalizes big integers and timestamps to the same representation as TzKT. Empty blocks advance the RPC checkpoint. Each RPC block’s events, provenance, and cursor are committed together.

A renewable D1 lease serializes scheduled/manual syncs. Checkpoint hashes and parent continuity detect reorganizations. Rebuilds clear only chain-derived events/provenance, preserving originals and metadata. `catalog_state` binds cursors to chain, contract, artist, source, start block and TzKT endpoint; switching identities rebuilds history. The first migrated TzKT run adopts existing cursors. Inventory preparation refuses incomplete catch-up. Catalog presentation trusts the selected source; delivery still verifies live chain views.

Deployed Workers retain five-minute scheduled sync. A Vite development plugin invokes the local runtime’s scheduled handler serially after server startup, continuing local simulated RPC catch-up after a 100 ms pause and returning to ten-second polling once caught up or on error; it uses the pinned Cloudflare Local Explorer API and exposes no application sync endpoint. Its timer stops with the server. Local storefronts refresh catalog data every ten seconds. Source errors appear in Inventory status and Worker logs. See [catalog sources](catalog-sources.md).

## Retirement and delivery

The Worker returns `braked` in the catalog and public index. It uses the confirmed
`emergency_braked` event for this chain, contract and artist across all website
IDs. RPC and TzKT share the event table and its rebuild rules. Repeated events
are harmless. Absent an event, it queries `is_braked` at RPC head minus two,
including during catch-up and when the start level could omit the event. A
missing or malformed view yields `null`, never a claim that sales are open.

A confirmed marker or unknown status disables checkout and publishing. The
Worker checks artist transaction preparation and checkout refreshes status
before requesting a signature. The browser sends retirement separately with
wallet and session address checks. Only the on-chain guard is authoritative.
The mirror retains original `active` flags, membership and reviews. Entitlement
still comes from `has_license` and `in_collection` without consulting sale
availability. Site operators must maintain the old address’s delivery service.

## Inventory routing

`site.config.json` holds shared branding and all five explicit execution/network modes. A build-time loader selects one mode and projects only its runtime fields into `SITE_CONFIG`; the Worker never receives the full mode list or Cloudflare resource configuration. Local remote-storage modes use `dev.remote` bindings to the deployed shop’s D1 and R2.

`inventoryPage` is optional per mode. Missing, null, and empty string all disable Inventory and its management APIs; buyer readiness does not depend on Inventory. A nonempty value is an artist-chosen custom path with no common default. Configuration-time validation rejects reserved paths and malformed URLs before constructing the Worker bindings. The Worker reads the validated path from `SITE_CONFIG`; it must not import the configuration's validator, because the Cloudflare Vite plugin blocks configuration dependencies in its dev runner. The Worker serves the Inventory shell only at this configured path and routes its APIs under `<inventoryPage>/api/`; the old `/admin` page and fixed `/api/admin/*` endpoints are disabled. A server-rendered page marker selects the Inventory UI without publishing the configured path in the client bundle. Buyer pages have no Inventory links, and public catalog JSON omits `inventoryPage` and the local request origin. The Inventory shell is non-cacheable and marked `noindex, nofollow`. Knowing the path never bypasses wallet authentication or artist authorization.

## Authentication

The signed challenge binds origin, chain, contract, wallet, role, nonce, and expiry. The origin is the selected local browser origin or deployed public origin; `origin` remains the public shop URL for contract metadata. Verification rejects challenges created for another origin/chain/contract even when local and deployed modes share D1. Verification checks the public key's wallet address and a real Tezos signature, then atomically consumes the challenge. Sessions contain a random token protected by HMAC; D1 stores only its digest and role. Cookies are Secure, HttpOnly, SameSite=Strict, host-only, and expire after one hour. Deleting the session revokes it; rotating the secret invalidates every cookie.

Only the configured artist address can obtain an admin session. An artist using a buyer session still needs to sign in as artist for administration. Origin checks protect mutations; browser wallet approval is required for every on-chain operation. Server sessions hold no signing authority.

## Publication and recovery

Original uploads use unique private keys and R2 multipart APIs. After completion, the Worker reads the original stream to compute SHA-256 and inserts an immutable catalog row. The listing builder takes its hash from that row, not a client claim. Uploading another original to the same established listing ID is rejected. Corrected originals use new IDs.

Off-chain metadata is saved when preparing a transaction; canonical fields become public only through confirmed indexed events. A rejected wallet transaction may therefore leave a recoverable draft/upload. Files are not automatically deleted. A failed confirmation poll does not mean submission failed: the UI displays the operation hash and admin submissions are recorded in D1.

Collection creation batches a closed record, membership changes, and the final open record. Closing a collection or removing its last member is similarly batched. The contract enforces author ownership and site consistency; the template enforces nonempty collections before opening.

## Public JSON

Listing and collection metadata use `art-sale/listing@1` and `art-sale/collection@1`, with string IDs to preserve large nats. Public discovery consumers should accept unknown fields. `order` is display order; chain membership remains authoritative. Public JSON allows CORS `*`; private/session/admin responses do not. Canonical HTML gets server-generated title, description, and Open Graph tags.

## Verification limits

The fast test suite exercises runtime storage and cryptography, transaction types, and positive/negative entitlement responses. The optional live TezBox suite also signs actual operations on the existing GAM deployment and tests Worker downloads against real chain views; see `tezbox-validation.md`. Neither suite proves RPC honesty, audits the contract, certifies browser-wallet compatibility, or verifies Cloudflare account provisioning. Complete the deployment acceptance checklist before production.

## Promotional image library

Promotional uploads do not require a work, original, sale, website registration, chain sync, or wallet transaction beyond artist sign-in. A file can be linked to multiple listings and collections, including unpublished IDs. Linked IDs are reserved when assigning the next work ID. Captions belong to the file and apply to every use. Uploads are PNG, JPEG, WebP, or AVIF, at most 5 MiB each; there is no application limit on the number of files or associations. Normal storage capacity, costs, and request rate limits still apply.

The first association in order supplies the storefront card and Open Graph cover. Moving an image to the front chooses the cover while preserving the relative order of the others. Removing an association retains the reusable file; deleting a library file requires removing all its associations first. Previously cached public image URLs may remain available after deletion.

Artist APIs under the configured Inventory path manage uploads, captions, associations, and covers immediately. Public `/api/promos/{listing|collection}/{id}` lists only images linked to a published work, in pages of 25 with an opaque `next` cursor passed as `after`. Entries include relative public URLs, captions, filenames, media types, sizes, and creation times. Listing/collection JSON advertises this paginated feed in `promotional_images`; its existing `previews` field remains a cover summary. The catalog carries only a cover reference per work, keeping catalog payloads independent of gallery size. Public image bytes are accessible to anyone who has their URL, including images not yet linked to published works; the complete library listing requires artist authorization.

Migration `0003_promo_files.sql` imports existing uploaded previews and removes their old draft references. It preserves R2 objects and keeps links independent of subsequent draft saves. Legacy imports have unknown size and media type in D1; actual delivery retains the object's R2 content type. Sample static previews remain supported in unconfigured local demos. Back up D1 and both R2 buckets together: promotional associations and captions cannot be reconstructed from chain events.

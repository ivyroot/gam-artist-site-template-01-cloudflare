# Deployment and artist onboarding

Use the project-pinned CLI through `npx cf` or npm scripts. The installed global v0.0.5 CLI does not have this project's required commands. Node 24.22.0 is pinned because the available beta CLI requires a current supported Node minor.

## 1. Configure a test deployment

On a fresh checkout, run `cp site.config.json.example site.config.json`. The example is versioned; your working file is ignored by Git and must be backed up separately. Do not repeat the copy over existing settings.

Edit `modes.cloudflare-testnet` in the single `site.config.json` first. Shared branding is at the top level; all mode settings are explicit. Supply:

| Field                      | Meaning                                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workerName`               | Unique Worker name for this artist and environment.                                                                                                      |
| `artist`                   | Artist's implicit Tezos wallet; receives payments and owns records.                                                                                      |
| `contract`                 | Existing shared GAM contract on the chosen test chain.                                                                                                   |
| `chainId`                  | Actual RPC chain identifier, not a network nickname.                                                                                                     |
| `rpc`                      | RPC base URL without a trailing slash.                                                                                                                   |
| `indexer`                  | Matching TzKT API origin without `/v1` or a trailing slash; required only for `catalogSource: "tzkt"`.                                                   |
| `explorer`                 | Matching explorer origin, e.g. the human-facing TzKT site.                                                                                               |
| `origin`                   | Exact HTTPS website origin, without trailing slash. Local Inventory also uses this public origin for onchain website registration.                       |
| `websiteId`                | Unused per-artist website ID, or the existing ID being restored/migrated.                                                                                |
| `inventoryPage`            | Optional custom Inventory path, such as `/stockroom-blue-42`; empty disables it.                                                                         |
| `contactEmail` (top level) | Public address for privacy and download help. Empty or omitted uses the origin hostname, e.g. `contact@shop.example.com` for `https://shop.example.com`. |
| branding                   | Name, tagline, and biography.                                                                                                                            |

Each mode also selects `catalogSource` (`rpc` or `tzkt`) and an optional numeric `catalogStartLevel` (inclusive, default `0`). The example selects RPC for local-dev and TzKT for the other modes. Missing source settings in an older working file retain TzKT. Local-dev contract and chain ID are blank placeholders, so populate them in the ignored working JSON. See [catalog sources](catalog-sources.md) before choosing a start block or switching sources.

The template does not originate a contract. Check the eight entrypoints against the supplied parameter snapshot, including `emergency_brake(unit)`. Verify all three views separately on the contract — `is_braked(address)`, `has_license` and `in_collection`. An older immutable deployment lacks the brake. Preserve its buyer service and keep any new contract’s data separate. Use a currently supported Tezos test network with matching wallet, RPC, and indexer support; the old plan's Ghostnet reference is not an automatic network selection.

Every mode starts with `"inventoryPage": ""`. Missing, `null`, and empty string all disable Inventory and its APIs while keeping the configured shop operational. Set a path only in the modes where the artist wants Inventory. A nonempty path must begin with `/` and contain one segment of 3–80 letters, numbers, hyphens, or underscores; common paths such as `/admin`, `/inventory`, and `/studio` are reserved. Buyer pages never link to it. Wallet authentication and artist checks remain mandatory.

Additional per-mode fields:

| Field                               | Meaning                                                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `localOrigin`                       | Dev listener and wallet origin. Use `http://localhost:5173` or `http://127.0.0.1:5173`. Leave empty on Cloudflare.                                  |
| `storage`                           | `local` uses simulated D1/R2; `cloudflare` connects real Cloudflare resources, including during a local run. Cloudflare modes require `cloudflare`. |
| `cloudflareAccountId`               | Account owning the deployed Worker and remote storage; empty lets the CLI select the authenticated account.                                         |
| `databaseId`, `databaseName`        | D1 UUID and name. Record the provisioned UUID here; local remote access must target that same database.                                             |
| `originalsBucket`, `previewsBucket` | Exact R2 bucket names for originals and public previews. Originals must remain private.                                                             |

The five modes are `local-dev`, `local-testnet`, `local-mainnet`, `cloudflare-testnet`, and `cloudflare-mainnet`. `cloudflare-dev` is rejected. For local Inventory against a deployed shop, copy its identity and resource settings to the matching local mode, set its public `origin`, and enable Inventory only locally. Authenticate the CLI to the owning Cloudflare account. Remote bindings perform real reads/writes; these are not sandbox copies. If using local simulated storage instead, apply the local migration before starting that mode:

```sh
npm run db:local -- local-testnet
npm run dev -- local-testnet
```

The migration command rejects modes configured for remote storage. The sample seed command is restricted to local simulated storage with no artist configured.

## 2. Validate and deploy

```sh
npm ci
npm run check
npm run deploy:dry-run -- cloudflare-testnet
npx cf auth login
```

For local runs use `.dev.vars.local-dev`, `.dev.vars.local-testnet`, or `.dev.vars.local-mainnet` (the generic ignored `.dev.vars` is also supported). Secrets are the exception to the single-file configuration: never put credentials in JSON.

Generate a fresh strong `SESSION_SECRET` in an ignored dotenv-format file such as `.env.staging-secrets`. Never put it in tracked configuration, logs, or frontend variables.

```sh
npm run deploy -- cloudflare-testnet --secrets-file .env.staging-secrets
```

Bindings with missing resource IDs can be provisioned during deployment. Verify the returned resources and account before serving customers. Configure a custom domain in Cloudflare or add the supported `domains` setting to the Worker config; ensure `origin` matches its actual URL. Testnet and mainnet use separate entries and resource names in `site.config.json`.

The new CLI does not write provisioned IDs back to `cloudflare.config.ts`. Record the actual D1 ID and R2 names in the corresponding entries of `site.config.json`. Do not assume an autogenerated resource name remains identical across fresh accounts.

Apply all pending database migrations, including `0002_catalog_sources.sql`, `0003_promo_files.sql`, `0004_site_license_terms.sql`, `0005_exhibition_prices.sql`, and `0006_export_checksums.sql`, to the actual provisioned D1 ID before running the updated Worker:

```sh
npx cf d1 migrations apply YOUR_D1_DATABASE_ID --dir migrations --mode cloudflare-testnet
```

`YOUR_D1_DATABASE_ID` must be the actual UUID, not `DB` or the database name. The local npm migration command deliberately targets only the local simulation and cannot migrate production. After migration, check `/api/health` and confirm the configured origin, bindings, and session secret.

## 3. Publish a first work

1. Open the custom `inventoryPage` URL you configured on the canonical site and sign in with the artist wallet. Buyer pages do not link to it.
2. Open **Website** and complete **Website registration**, marked **Required before publishing**. Approve the registration in your wallet and wait for confirmed history to sync. Publishing works and collections stays locked until this artist's website ID is registered to this site's canonical origin; the server enforces the same check. Resolve an ID conflict before signing; registrations are artist-scoped upserts, so check any use of the same artist in other deployments. Registration is required once for this website, not for every publication.
3. Open **New Art**. The form assigns the next listing ID automatically. Upload an original, and wait for server-side hash verification. Upload reduced public promotional images, or choose images from the reusable library.
4. Enter title, type, description, independent tier prices, and activity. Zero disables a tier. The static display license at `/terms` applies across all artworks and collections. To change it, edit `public/terms.md`, keep the purchase summary in `src/client/main.tsx` consistent, review the diff, commit a copy of the published version, and rebuild/redeploy. No Inventory editor or onchain transaction is needed for wording changes.
5. Approve the transaction in the wallet. Wait for confirmation and sync. Both sources import history two levels behind the RPC head (and the TzKT head when selected); an additional block may be needed after confirmation.
6. Choose **+ New collection** to create a collection and select works from this site. Creation/opening is a wallet batch.

**Inventory** lists synced works and collections, including inactive items. Select a row to edit it. **Promo Photos** opens the reusable promotional image library. Use the artwork or collection editor to link images and choose a cover.

Before launch, review the returns and refunds policy for the markets you serve. Check whether immediate digital delivery requires separate consent, acknowledgment of lost withdrawal rights or a durable confirmation for the buyer. The template records no acceptance receipt and the license checkbox covers only the license terms. See [UK guidance on digital downloads](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) and [EU guidance on distance selling](https://europa.eu/youreurope/business/selling-in-eu/selling-goods-services/ecommerce-distance-selling/index_en.htm). Test the notices for artwork and collection purchases, including repeat purchases.

Before launch, verify that the website manager receives mail at the address shown on `/privacy` and download errors. The template does not create a mailbox. Keep `[contact email]` in the contact paragraph of `public/privacy.md` for automatic linking.

The display license is bundled from `public/terms.md`; it does not require D1 terms configuration. Old site-wide and per-artwork wording remains in legacy database records but is ignored. Retain dated source versions for earlier sales; GAM does not store terms text, a terms hash, or an acceptance record.

Use a new buyer wallet to purchase a display license. After confirmation, sign in and compare the downloaded bytes' SHA-256 with the chain value. Repeat with a collection-only work, a later addition, and a removed member.

**Artist Name** is a separate, optional action. It changes the artist wallet's onchain name across its websites, can be updated independently at any time, and does not register or rename a website. Account shows when the current Artist Name was set, using the viewer’s local calendar date. Submitting identical name bytes leaves that date unchanged. Earlier GAM contracts store only the name, so Account omits the date for those deployments. The website title remains the branding `name` in `site.config.json`.

## Deployment button

Cloudflare's current deployment-button guide documents Wrangler configuration; this project uses the new `cloudflare.config.ts` workflow. Fresh-account button compatibility and database migration orchestration have not been demonstrated. Do not advertise a working one-click button yet. Keep one configuration source of truth; verify an adapter or supported native path before adding the button.

## Production acceptance checklist

- Fresh account deployment, custom domain, secret input, resource provisioning, and migration are reproducible from this guide.
- Real wallet pairing, signature login, artist registration, listing/collection batches, purchase confirmation, and review timing pass on the selected test chain.
- Direct listing and collection licenses deliver matching originals; removal denies collection-derived access; sale closure preserves existing access.
- Wrong-wallet administration, nonce replay, stale membership, RPC failure, missing files, and cross-origin requests fail safely.
- Large uploads/hash verification fit the chosen CPU/memory budget. Browser download behavior works on target desktop and phone browsers.
- Backups restore into a fresh deployment, preserving file keys, catalog metadata, and website identity.
- Shared mainnet contract address and readiness are independently confirmed before setting production configuration.

Then configure `modes.cloudflare-mainnet`, provide a separate production secret, and run `npm run deploy -- cloudflare-mainnet --secrets-file .env.mainnet-secrets`. Production launch and its transaction validation remain a separate step from this local implementation.

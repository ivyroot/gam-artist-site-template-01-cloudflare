# Operations and recovery

## Storage and secrets

Back up original R2 objects, the public preview bucket, and D1. Chain-derived events can be rebuilt; original artwork, private catalog keys, and off-chain metadata cannot. Keep a separate local copy of every original before publishing. Preserve filenames, MIME types, sizes, and hashes along with objects.

Use Cloudflare's supported D1 export/restore and R2 object-copy tools for your account. Test restoration in a separate Worker with separate bindings before relying on the backup. Never point a preview build at production resources. Do not include cookies, session tokens, private object keys, signing secrets, or wallet signatures in log exports.

Rotate `SESSION_SECRET` using Cloudflare's runtime secrets mechanism or `cf deploy --secrets-file` with an ignored file. Rotation invalidates all current cookies. Existing on-chain licenses remain valid; buyers sign in again. Clean up the old ignored secret file when no longer needed.

## Emergency Brake

Use this only to retire an artist address permanently. There is no global pause,
administrator, recovery authority, reset or unbrake. A thief with signing access
has the same power as the artist. Losing all access to the wallet also loses the
ability to activate the brake.

1. Verify the chain, GAM contract and full artist address. In the configured Inventory, sign in as artist, select **Retire artist address…** under **Emergency Brake** and type `confirm end account` exactly. The action is independent of publishing and sync. Review and approve just `emergency_brake` with `Unit` and zero tez in the wallet. Fees still apply. Never enter a key or seed phrase on the site.
2. If the site is untrusted or unavailable, use a trusted wallet supporting contract calls from that same address. The contract takes no artist parameter. Only the immediate sender is retired.
3. Save the operation hash. Check for an applied receipt and `is_braked(artist) = True` at a confirmed block. The site waits for three confirmations and reads two blocks behind head. A submission or timeout alone proves nothing. A repeat leaves the marker intact and emits another receipt.
4. Check the final URLs, membership and sales history. A purchase executed before retirement may succeed. Later purchases fail with `ARTIST_BRAKED` even for active works. A prior redirect, removal or payout cannot be reversed by braking. Warn buyers through a trusted channel if any URL was compromised.
5. Secure the wallet, hosting, domain and file store separately. Rotate compromised site credentials and revoke sessions. The brake only constrains GAM. It does not revoke off-chain access. Keep serving and backing up the original site, catalog, terms and files. Verify direct and collection downloads using an existing buyer. Reviews remain available under the original rules.

Old licenses remain tied to the same contract and retired artist address.
Use a separate identity and separate site data for future sales. Changing a
configuration cannot migrate licenses or retrofit immutable legacy contracts.
On an unavailable or incompatible status view, the template locks publication
and checkout while retaining buyer verification. Verify the configured RPC and
ABI before diagnosing a retirement. A site lock alone cannot stop on-chain sales.

## Failure recovery

| Symptom                                     | Action                                                                                                                                                               |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty catalog after a confirmed transaction | Run Inventory sync; check the selected source and catch-up status. Deployed sync runs every five minutes; local dev automatically continues about every ten seconds. |
| Sync says another run is active             | Retry after the active run finishes; the lease expires after three minutes if interrupted.                                                                           |
| Reorganization detected                     | Sync clears chain-derived events and rebuilds from history; retain all artwork and metadata.                                                                         |
| Wallet confirmation polling failed          | Use the displayed operation hash and chain explorer before resubmitting. Admin hashes are retained in D1 `operations`.                                               |
| Upload finished but publication failed      | Original is retained. Use the same listing ID to prepare publication again. Do not upload a different original over that ID.                                         |
| Upload part failed                          | The browser aborts that multipart attempt; retry the upload. R2 also expires incomplete multipart uploads. No published originals are auto-deleted.                  |
| Worker crashed after multipart completion   | The completion handler can hash the already committed object on retry while its upload record exists. Inspect admin status/file catalog before starting over.        |
| Download denied after collection change     | Verify current membership and the buyer's direct or collection license; local metadata cannot override the chain.                                                    |
| Missing object or hash/catalog mismatch     | Restore the exact original and catalog row from backup. Do not change the on-chain hash or silently serve another export.                                            |
| Expired buyer session                       | Sign in again. Version 1 allows unlimited reauthentication and licensed redownloads.                                                                                 |

## Inventory access

Open the custom URL stored in the active mode’s `inventoryPage` in `site.config.json`. Missing, null, or empty string disables Inventory and its APIs without affecting buyers. Inventory can run only on your computer while the public Cloudflare mode leaves it disabled; configure both modes to use the same Cloudflare database and buckets. There is no `/admin` fallback and no buyer-facing link. If you forget it, recover it from your working `site.config.json` or its private backup; do not add a public redirect. To change it, edit the configuration and redeploy: the Inventory page and its API routes move together. Sessions still require the configured artist wallet; a custom URL is not a substitute for authorization.

## Domain migration

After retirement the on-chain URL is frozen. Maintain the registered domain.
The following URL update procedure applies only before retirement.

Copy R2 objects/previews and restore D1 into the replacement infrastructure. Keep the artist wallet, contract, chain, website ID, and private file mapping. Set the new canonical origin, deploy with a fresh secret, and verify an existing licensed buyer can download exact matching bytes. Update `set_website` with the existing website ID and new URL using the artist wallet. Cookies do not migrate; users sign in on the new host.

A new artist wallet is a new on-chain identity and requires a separate deployment. Changing configuration does not transfer listings or licenses.

## Costs and limits

Measure request counts, RPC/indexer latency, D1 rows read, R2 storage/operations, upload hashing CPU, and observability volume with representative artwork. Free-tier limits and prices change; check current Cloudflare terms before publishing a cost claim. Streaming avoids loading an entire original into Worker memory, but hashing still consumes CPU proportional to file size.

The current multipart path buffers at most one 8 MiB part per upload request and accepts at most 128 parts (1 GiB total). Public previews are limited to 5 MiB. Original downloads stream directly from R2 and ignore range requests; retries transfer the entire file. Browser-native multi-download requests can be blocked by browser policy, so retain individual links.

The initial catalog replay reads all retained events for one artist. Profile larger histories before scaling; replace it with transactional materialized projections while retaining replayable events if needed. Download/library entitlement checks intentionally prioritize correctness over caching.

## Template updates

Back up `site.config.json` privately: it is ignored by Git, and the versioned `.example` does not contain your settings. Preserve resource IDs, secrets, database, and R2 objects too. Read migration notes, back up, run checks, apply new D1 migrations, and validate in staging before upgrading production. Keep the shared GAM contract address under careful review: an unintended change redirects all future purchase calls.

Run `npm run check` and `npm run deploy:dry-run -- cloudflare-testnet` locally before deploying to Cloudflare. This template has no GitHub Actions or code execution on GitHub; GitHub is only a source repository. Deployment runs through Cloudflare.

## Catalog source upgrades

Apply `0002_catalog_sources.sql` before running the updated Worker. `npm run db:local` applies both current idempotent schema files to simulated storage; deployed/remote databases need `cf d1 migrations apply` against their actual database ID. Back up the database first. See [catalog sources](catalog-sources.md) for source switching, historical receipt requirements, and progress interpretation.

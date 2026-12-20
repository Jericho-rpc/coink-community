# Owner release

From a clean clone of main: npm ci, node --import tsx scripts/verify.mjs, npm run build, npm start. Verify chart, news, local configuration and history with isolated local data. Confirm version in manifest and lock, license and notices. Publish only after review.

    git tag -a vX.Y.Z -m "CoinK Community vX.Y.Z"
    git -c core.autocrlf=false archive --format=zip --prefix=CoinK-Community-X.Y.Z/ -o ../CoinK-Community-X.Y.Z.zip vX.Y.Z

Verify contents against the tag, compute SHA-256 and upload the source archive and SHA256SUMS.txt to a GitHub Release for the pushed tag. Preserve all earlier releases. To revert, back up local data and use a compatible previous release; do not move a published tag.

Before tagging, replace the first Unreleased heading with its release date. Run `node scripts/version.mjs vX.Y.Z` against the intended tag; it verifies both READMEs, the lock, workspace UI, catalog, guide and changelog. Run the same checks as `.github/workflows/verify.yml` (including a production startup in a disposable directory) and review [wallet maintenance](docs/wallet-maintenance.md). Verify the published tag and checksum before announcing an upgrade. Development checkouts can differ from `releases/latest`.

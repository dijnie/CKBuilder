#!/usr/bin/env bash
# Runs every proof-type case on the OffCKB devnet: one valid proof, four
# malformed proofs, a modification and a destruction. Run `offckb node` first
# and `pnpm run deploy -- --network devnet --yes` once.
set -u
cli() { node scripts/proof-type-cli.js --network devnet "$@"; }

echo "=== certify (should be ACCEPTED)"
out=$(cli certify ../../week-05/work/assets/original.png)
echo "$out"
proof=$(echo "$out" | grep -oE '^Proof 0x[0-9a-f]{64}:[0-9]+' | cut -d' ' -f2)

for kind in short marker long-label utf8; do
  echo; echo "=== bad $kind (should be REJECTED)"
  cli bad "$kind"
done

echo; echo "=== modify $proof (should be REJECTED with 14)"
cli modify "$proof" renamed.png
echo; echo "=== destroy $proof (should be ACCEPTED)"
cli destroy "$proof"
exit 0

# Step 9E recovery source snapshot

Archive-only branch. Do not deploy or merge this tree. These paths preserve exact deployed source and recorded migration from the recovery project; overlay onto the pinned recovery source only after review. No keys, policies, payment rows or provider data included. No production changes.

Recovery base: 7fa7f2baed576c4c6b8a19899ece06a4b0595bff

[
  {
    "slug": "recovery-package-checkout",
    "version": 2,
    "verify_jwt": true,
    "bundle_sha256": "adccf3d7771431a44800e2e45a1018efe42fcc59bef25bca1eb2219ad5115d21"
  },
  {
    "slug": "recovery-sandbox-stripe-webhook",
    "version": 4,
    "verify_jwt": false,
    "bundle_sha256": "14f60ec02bd641f1f3eccf6f173ec56f1d08cfce7c27becba593058ecf474e5c"
  }
]

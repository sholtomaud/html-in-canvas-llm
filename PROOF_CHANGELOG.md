# Proof Attestation Changelog

Append-only cryptographic proof ledger. Each entry chains its attestation digest to the previous entry so editing or removing historical proof records breaks the chain. Entries before the SHA-384 migration are SHA-256 and stay verifiable; the chain cannot return to SHA-256 once it has moved on.

## 2026-12-19T09:41:49Z — `6d76c20` (PASS)

- **Commit:** `6d76c20`
- **Timestamp:** `2026-12-19T09:41:49Z`
- **Hash Algorithm:** `sha384`
- **Proof Lock Root SHA-384:** `1ffce307cb87274201ff8c2a2a8192c8bcf00806dc69ed13f79bc5a1a619f74843bd67cc510987d0e82442484218b015`
- **Verdict:** `PASS`
- **Summary:** Initial seal: the app's first unit and end-to-end tests and its verification harness.
- **Previous Attestation:** `000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000`
- **Attestation SHA-384:** `fdf39e7ffdbfc53a3f91a29679d6d3c2795eaed9ef990fd7e93ad9662721430889cca972327a94c2ec439eed952e33f9`

## 2026-12-19T09:48:38Z — `854e47f` (PASS)

- **Commit:** `854e47f`
- **Timestamp:** `2026-12-19T09:48:38Z`
- **Hash Algorithm:** `sha384`
- **Proof Lock Root SHA-384:** `22f6e14e88795f10c2014f0a6b7ef91f646619ee019af6ed4e96900499ef541067c32b03c965c197c0ce0a079aba9313`
- **Verdict:** `PASS`
- **Summary:** Re-seal before first merge: the mocked Claude test now answers the CORS preflight WebKit sends to page.route; no assertion changed.
- **Previous Attestation:** `fdf39e7ffdbfc53a3f91a29679d6d3c2795eaed9ef990fd7e93ad9662721430889cca972327a94c2ec439eed952e33f9`
- **Attestation SHA-384:** `e5031069b8b9f6d310000439a1a405857dd9ccd857e110696fae4caedb755bdbe6ac4d4e77d1f476dfce9df37075be03`

## 2026-12-19T09:51:19Z — `3bfbf08` (PASS)

- **Commit:** `3bfbf08`
- **Timestamp:** `2026-12-19T09:51:19Z`
- **Hash Algorithm:** `sha384`
- **Proof Lock Root SHA-384:** `396f965a6ed1ff7060ea46ec03dc07e08ff659807b9a6a69f29fc7cbdd7217ada670b913390f8bd447a8fca7ef789999`
- **Verdict:** `PASS`
- **Summary:** Re-seal before first merge: the mocked Claude test checks the chat reply before the panel, so a failure shows the chat's error; adds an assertion, removes none.
- **Previous Attestation:** `e5031069b8b9f6d310000439a1a405857dd9ccd857e110696fae4caedb755bdbe6ac4d4e77d1f476dfce9df37075be03`
- **Attestation SHA-384:** `3d1cc230c4861da71137a4f3809080929e24567dd9787e28eea9f1b17cfb9c439ce3a8c6257a58aae510527cd451b57f`

## 2026-12-19T09:54:25Z — `e480e04` (PASS)

- **Commit:** `e480e04`
- **Timestamp:** `2026-12-19T09:54:25Z`
- **Hash Algorithm:** `sha384`
- **Proof Lock Root SHA-384:** `150205c56ab8fbbb038de0e980229b2ffc5d5178859e67c74697181115a75b5e7f9c1601d952bb1f0b6e2f6d35543fe8`
- **Verdict:** `PASS`
- **Summary:** Re-seal before first merge: the mocked Claude test blocks service workers so WebKit routes its requests to the mock (CI showed them reaching the real API); the wrong preflight handler is removed; no assertion weakened.
- **Previous Attestation:** `3d1cc230c4861da71137a4f3809080929e24567dd9787e28eea9f1b17cfb9c439ce3a8c6257a58aae510527cd451b57f`
- **Attestation SHA-384:** `82a22749e405bf9a642a61bf1c59ae98cba670be810f60613a7bfaeb66d54031e866afe4068e794144a4963a0e418b7d`

## 2026-12-21T07:58:53Z — `16f3c0f` (PASS)

- **Commit:** `16f3c0f`
- **Timestamp:** `2026-12-21T07:58:53Z`
- **Hash Algorithm:** `sha384`
- **Proof Lock Root SHA-384:** `699480ca0c124f5b7c9047873f78a0606e3cf542aa53ea61c9a841889105b58eb50b73f9bdc03443cab6f09361639fcd`
- **Verdict:** `PASS`
- **Summary:** playwright.config.js: the sub-path webServer passes --bypass-lock to vite build and vite preview, because Vite 8.4's command lock refuses a second preview of the same project. No test is skipped or loosened; all 40 e2e tests still run.
- **Previous Attestation:** `82a22749e405bf9a642a61bf1c59ae98cba670be810f60613a7bfaeb66d54031e866afe4068e794144a4963a0e418b7d`
- **Attestation SHA-384:** `eb4d0af51fec3d8a244cd812e15977a786b49d2f1b8aed55c38ef4e933adb8368e132df018f9b78980ba0ceb3036042e`

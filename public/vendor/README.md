# Mozilla Readability

Vendored from `@mozilla/readability` version 0.6.0:
https://github.com/mozilla/readability/tree/0.6.0

Npm tarball: https://registry.npmjs.org/@mozilla/readability/-/readability-0.6.0.tgz
SHA-512 (base64): `juG5VWh4qAivzTAeMzvY9xs9HY5rAcr2E4I7tiSSCokRFi7XIZCAu92ZkSTsIj1OPceCifL3cpfteP3pDT9/QQ==`

- `Readability.js`: upstream code with an ESM named export appended. Apache License 2.0; copyright and notice are preserved in the source and `LICENSE.md`.
- `JSDOMParser.js`: upstream code with an ESM named export and a private DOM namespace in place of browser-global mutation. Mozilla Public License 2.0; the notice is preserved in the source. The modified source is distributed alongside the app. License: https://mozilla.org/MPL/2.0/.

The parser does not execute publisher scripts or initiate page subresource requests. Readability extracts article content; it does not sanitize it. On Deck sanitizes extracted HTML using its existing rendering allowlist before display.

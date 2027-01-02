# DCC Validator

**[Open DCC Validator in your browser](https://vanaheimr.github.io/DCCValidator/)**

[![CI](https://github.com/Vanaheimr/DCCValidator/actions/workflows/ci.yml/badge.svg)](https://github.com/Vanaheimr/DCCValidator/actions/workflows/ci.yml)
[![Nightly](https://github.com/Vanaheimr/DCCValidator/actions/workflows/nightly.yml/badge.svg)](https://github.com/Vanaheimr/DCCValidator/actions/workflows/nightly.yml)
[![Conformance CI](https://img.shields.io/github/actions/workflow/status/Vanaheimr/DCCConformanceTests/ci.yml?branch=master&label=Conformance%20CI)](https://github.com/Vanaheimr/DCCConformanceTests/actions/workflows/ci.yml)

Compare [DCC.TS](https://github.com/Vanaheimr/DCC.TS) and
[DCC.RS](https://github.com/Vanaheimr/DCC.RS) compiled to WebAssembly inside
the browser. The static application supports **DCC 3.4.0-rc.4** and **D-SI 2.3.0**.
It uses a disposable worker, same-origin resources and local schemas.
Certificate data stays in memory unless you download an export.

## Use the validator

1. Open a file, drop it on the editor or paste UTF-8 XML, hex or Base64.
   Binary inputs support mCBOR-DCC v1 and attached COSE_Sign with empty external AAD.
   Select an example to try a reversed date, a fresh signature or a changed reading.
2. Select **Validate** or press Ctrl+Enter. Review both columns for XSD,
   the local 98-rule Schematron profile, signature integrity and key trust.
   Each example signature uses a fresh ephemeral key.
3. For an authenticated check, select **Key trust**, choose the matching algorithm
   and paste the independent public SPKI in PEM or Base64. Select **Revalidate**.
   The same pin must verify every signature. Do not enter a private key.
4. Save the JSON report or compare the canonical XML and binary encodings.
   Signed documents that cannot be re-encoded safely retain their original bytes.
   COSE envelopes are never silently exported as unsigned documents.

The report's `valid` covers agreement and the applicable document checks.
An unsigned certificate or a valid embedded signature can pass with
`authenticated: false`. A supplied pin is mandatory for authentication.
A successful profile check does not establish physical correctness,
accreditation or X.509 path validity. Inputs are limited to 8 MiB and
worker execution to 60 seconds. English and German interfaces are available.

## Document tree and comparison

Choose **Examples → Reversed dates**. In **Findings**, follow the link under
`DATE-ORDER`. The tree expands the correct branch and selects the end date.
**Show source** selects its name in the original XML. **Findings** on a selected
node filters the list to that element or attribute. Use **Show all findings**
to clear the filter. Location links require an exact expanded XML path or a
matching parser line and column. Messages without either remain visible.

- Switch between **Source** and **Tree** after validation. Search by name,
  attribute or value. Enter and Shift+Enter move between hits. Use the arrow
  keys to browse, Home and End to jump, and Space to toggle a branch.
- The tree uses the namespace-resolved DCC.TS parse. Sibling positions count
  elements with the same namespace URI and local name, independent of prefix.
  For mCBOR-DCC and verified COSE payloads the tree shows decoded XML only
  when both engines return identical XML. Source links are XML-only.
- Tree previews cover at most 25,000 elements and attributes and the first
  4,096 UTF-16 units of each direct value. A notice identifies a partial tree
  and an ellipsis marks shortened values. These limits apply only to browsing
  and search. The worker runs the original validation independently.

**Comparison** aligns Schematron findings by rule and expanded location.
It matches exact duplicates first, preserves multiplicity, and distinguishes
changed severity or text from a missing finding. Filter by checks, findings or
diagnostics and select **Differences only**. Try **Invalid number** to see two
different XSD explanations of the same rejection.

The JSON report retains both engines' results. In `comparison.findings`,
`ts` and `rs` are zero-based indexes into the corresponding original arrays,
or `null` for an absent finding. `comparison.checks` includes algorithms in
signer order, parse and validation outcomes, integrity, trust, and exact
encoding comparisons. Offsets are zero-based UTF-16 units for XML and bytes
for mCBOR-DCC. A missing encoding is unavailable, even when both omit it.
Provider diagnostics are compared separately and never change `match`.
The original document and tree are excluded from the report.

## Build and test

Use Node.js 26, npm, Git, curl, tar and stable Rust with rustup.
The first build needs internet access for the pinned sources and tools.
On x64 Linux and Windows the build checks the wasm-bindgen archive against
a pinned SHA-256 digest. Elsewhere install `wasm-bindgen-cli 0.2.132` or
set `WASM_BINDGEN` to an absolute path to the executable.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open [the local app](http://127.0.0.1:4173/). To deploy, serve the contents
of `dist/` over HTTP with the `application/wasm` MIME type. CI also provides
that directory as the **DCCValidator** artifact.
On pushes to `master`, CI publishes the tested Linux build to GitHub Pages
after the browser tests pass on both Linux and Windows.

```sh
npx playwright install chromium firefox webkit
npm test
```

CI uses the npm lockfile. Nightly tests the latest published
`@vanaheimr/dcc`. Both run the comparison and indexing tests, then exercise tree navigation,
source links, diagnostics, downloads, key pins, signature mutations and network isolation in all three engines on Linux and Windows.

## Rust source

The standalone build checks out [the pinned DCC.RS revision](https://github.com/Vanaheimr/DCC.RS/commit/e66a457961a28510a7531e8eeb7434e2f1c3912d)
under `.build/`. Set `DCC_RS_DIR` to test a local DCC.RS checkout directly.
Compiled WebAssembly is generated during the build.

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for schema and dependency notices.

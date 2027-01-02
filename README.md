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
3. For authentication, open **Key trust**. Either choose an algorithm and
   supply the independent public SPKI in PEM or Base64 for every signature,
   or configure [CA anchors](#offline-x509-certificate-paths). Select
   **Revalidate**. Do not enter a private key.
4. Save the JSON report or compare the canonical XML and binary encodings.
   Signed documents that cannot be re-encoded safely retain their original bytes.
   COSE envelopes are never silently exported as unsigned documents.

The report's `valid` covers agreement and the applicable document checks.
An unsigned certificate or a valid embedded signature can pass with
`authenticated: false`. Authentication requires an independent key pin
or CA trust policy. A successful profile check does not establish physical
correctness or accreditation. Inputs are limited to 8 MiB and
worker execution to 60 seconds. English and German interfaces are available.

## Offline X.509 certificate paths

In **Key trust → X.509 trust anchors**, paste one to sixteen independent
PEM CA certificates. Use the current time or specify the UTC verification
time. Changing the policy clears the previous result. The application never
imports an embedded root as an anchor. It does not retrieve missing issuers.

**Signature details** shows each algorithm, both engines' verdicts, the
leaf-first chain, subjects, issuers, validity periods, SHA-256 fingerprints
and the selected anchor. A valid signature may have an untrusted path.
Every signer must pass the selected policy, including any inner XML signatures.
The JSON report keeps path evidence separate from document checks.

XMLDSig verifies the key. Its `KeyInfo` certificate bytes are outside
the signed reference. COSE authenticates the protected chain (`x5chain`)
or a protected leaf thumbprint (`x5t`). Revocation and timestamps are
unchecked. The selected time is no proof of when the document was signed.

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

## Measurements and matrices

Select **Examples → Calibration curve and matrix** to explore the
[DC example](src/analysis.xml). The seven correction values have asymmetric
coverage intervals. The separate repeatability series has a 5 × 5 covariance
matrix. Select a point or a matrix cell, then **Show in tree** to inspect
the corresponding value element. Compact lists share one XML element.

- **Measurements** draws scalar readings, explicit and compact real lists,
  and complex values as real versus imaginary or magnitude versus phase
  coordinates. Units stay separate. Select a vertical series and optionally
  a complete horizontal series of the same length. An unambiguous
  `basic_referenceValue` in the same data container, with the same unit and
  length as a `basic_measuredValue`, is preselected. Check the pairing before
  interpreting a curve. Lines connect ordered points with a strictly monotone
  horizontal axis. They imply no fitted model or extrapolation.
- Click a point or use the slider and arrow keys. Zoom follows the selected
  reading. Toggle **Intervals** to show horizontal and vertical bars. Standard
  and expanded uncertainties give symmetric ±u and ±U bars respectively.
  Coverage intervals use their original lower and upper limits. The selected
  point retains decimal scale, units, coverage factor and probability when given.
- **Matrix** reads D-SI columns in document order. Select **Correlation** to
  compute each coefficient from the corresponding covariance and variances.
  This view uses the two validators' Schematron findings, including positive
  semidefiniteness (PSD). An invalid or unresolved matrix, zero variance or
  incompatible units leave coefficients undefined. Mixed units have no shared
  covariance color scale. The detail strip shows source covariance or the
  coefficient rounded to six decimal places using integer arithmetic.

Plotting requires both schema checks to pass. Other failed checks remain
visible. These views do not affect validation, trust or the JSON report.
For binary documents the same preview conditions apply as for the tree.
The preview covers up to 200 series, 10,000 readings, 32 matrices and 4,096
matrix cells per document, within the tree limit. Use the slider to move
through windows of up to 160 points. Non-finite readings, unsupported decimal
widths and incomplete data can produce a partial view.

## Uncertainty and conformity laboratory

Open **Laboratory** for a reproducible 800 V example, or select a scalar point
under **Measurements** and choose **Open in lab**. The latter copies the reading
and its unit. It uses a reported standard uncertainty when available, or
divides an expanded uncertainty by its coverage factor if the result fits
exactly in 18 decimal places. Check the inputs and fill in missing values.
Imported points start without tolerance limits. The scenario stays local
and leaves the certificate, verdict, trust checks and JSON report unchanged.

1. Enter one to six standard uncertainties in the reading's unit, signed
   sensitivities and pairwise correlations. The model is
   `Y = y + Σ cᵢ Xᵢ`, where the inputs are jointly normal deviations with
   mean zero. The budget and correlations are scenario assumptions.
2. Set the GUM coverage factor `k` separately from the Monte Carlo coverage
   probability (90%, 95% or 99%). Choose a symmetric or shortest interval,
   1,000, 5,000 or 10,000 trials and a seed. Select **Calculate**.
   The histogram shows the DCC.TS draws. The table compares `y ± k u` with
   the sampled interval. Expand the details for both engines' results and
   the allocated variance of each component.
3. Optionally enter two tolerance limits and a non-negative guard width
   `w`, either fixed or `r × U`. For the multiplier both engines use GUM
   expanded uncertainty `U` rounded to 12 significant digits. The acceptance
   limits move inward by `w` on each side and must stay distinct.
   The marker shows the estimate and the whisker shows `±U`. The decision
   uses the estimate, the limits and the chosen rule.

Binary decisions include both acceptance limits. **pass / noPass** and
**fail / noFail** report only the selected conclusion or its absence.
With a positive guard, the non-binary rule gives a conditional pass from
each acceptance limit through the corresponding tolerance limit, and a
conditional fail outside tolerance up to one guard width beyond it.

Each calculation runs both engines in a disposable worker with a 60-second
timeout. Editing a field cancels pending work and clears stale results.
The comparison requires exact agreement on variance and decision status
and compares standard and expanded uncertainties, variance allocations,
Monte Carlo mean and interval endpoints to 12 significant digits. A mismatch
shows both sets of results and suppresses the shared decision.

## Build and test

Use Node.js 26, npm, Git, curl, tar and stable Rust with rustup.
The standalone build downloads [pinned sources](#library-sources) as needed.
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

The conformance suite sets `DCC_GOLDEN_DIR=../../vectors/golden` to compare
all golden measurement projections and replay the calibration and covariance fixtures in XML and mCBOR-DCC in all three
browsers. Standalone tests use the bundled examples.

CI uses the npm lockfile. Nightly installs the latest published
`@vanaheimr/dcc`. See the exception for version 0.7.0 below. Both run the comparison and indexing tests, then exercise tree navigation,
source links, diagnostics, downloads, key pins, signature mutations and network isolation in all three engines on Linux and Windows.

## Library sources

The standalone build checks out [DCC.RS](https://github.com/Vanaheimr/DCC.RS/commit/632cd87947e7a0b5fc4a3bcc8bff0fbf351a539f)
under `.build/`. The npm release 0.7.0 predates the X.509 path API.
When that version is installed, the browser bundle uses the pinned
[DCC.TS sources](https://github.com/Vanaheimr/DCC.TS/commit/94abe1aa303c88d0eab5e078c786514812fe7ed5)
built with their own lockfile. Newer npm releases must supply the API directly.

The conformance suite sets `DCC_RS_DIR` and `DCC_TS_DIR` to its own
checkouts after building DCC.TS. Set `DCC_PATH_CASES` to the
public JSON from `python -m tools.certificate_paths` for the extended matrix.
Compiled WebAssembly is generated during the build.

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for schema and dependency notices.

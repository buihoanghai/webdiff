# WebDiff

Compare full-page and viewport screenshots, pixel by pixel. Supply explicit paths or ask a separate MCP crawler to discover the union of both sites. Run the CLI in CI or expose three local MCP tools. No site, credentials or release workflow are built in.

## Get started

Requires Node.js 22.18+ and Chromium system libraries. From a checkout run `npm ci && npm run build` and substitute `node dist/cli.js` for `webdiff`. Alternatively install the release tarball with `npm install -g ./buihoanghai-webdiff-1.0.0.tgz`.

```sh
webdiff install-browser
webdiff capture https://reference.test/account --output snapshot
webdiff compare https://reference.test https://candidate.test --path / --path '/app#orders' --output review
```

For automatic discovery, install [crawling-website v2.0.0](https://github.com/buihoanghai/crawling-website/releases/tag/v2.0.0) separately, run `crawl install-browser`, and put `crawl` on a trusted PATH or set `WEBDIFF_CRAWLER_BIN` to its absolute executable path. No installation or download happens during comparison.

```sh
webdiff compare https://reference.test https://candidate.test --max-pages 100 --output review-all
webdiff compare https://reference.test https://candidate.test --reference-token-env LEFT_TOKEN --candidate-token-env RIGHT_TOKEN --output review-private
```

Use separate runs for different roles. Inject secrets into the named environment variables out of band. Capture uses `--reference-token-env`. Never supply secrets in URLs. The browser sends Bearer credentials to the selected origin only over HTTPS or explicitly enabled loopback fixtures. No interactive login, cookie import or password exchange. Two equal login screens can mask a failed session. Validate access separately.

### Selecting pages

Repeat `--path` with URL-encoded relative paths beginning with a single slash, using bare origins as targets. Without `--path`, both start paths must match. WebDiff invokes `discover_urls` via stdio twice with separate credentials. The sorted union includes fragments, queries and paths found on only one side. The optional `--concurrency`, `--max-depth` and `--max-pages` apply per discovery. To opt into operator-approved clicks on disposable sites set `WEBDIFF_CLICKS` to a JSON selector array and pass `--isolated`. Clicks discover routes only. Captures navigate directly, so transient state that lacks a URL is outside coverage.

### Results

- stdout gives a JSON summary and report directory. `--output` must be a new directory under a trusted existing parent. Open `index.html` locally to filter by path, result or viewport, view side by side, drag the overlay slider or inspect the pink diff. `results.json` lists final paths, coverage, errors, dimensions, changed counts and ratios. Image filenames use row ID, side (reference, candidate or diff) and mode (screen or full).
- Exit **0** for SAME or successful CAPTURED, **1** for DIFF, **2** for ERROR. Any RGB channel change counts, even one unit on one pixel. Missing pixels count once over the union of image areas. A one-sided route or different final path also counts as a difference. An incomplete inventory, HTTP error, unreadable asset or capture failure takes precedence. Invalid configuration or a missing crawler can stop the run before a report exists. Require exit 0 and a fresh report for CI.
- Defaults are `--viewport desktop,mobile` (1356×954 and 390×844 at scale 1) and `--settle-ms 350`. Use one name to narrow the run. Chromium uses UTC, en-US and reduced motion. Each navigation has a new context. Images and fonts are awaited and animations are disabled for capture. Maximum image area is 24 million pixels. Use identical browser binaries, fonts, test data and stable clocks. Dynamic content and antialiasing can cause differences. This measures rendered pixels, without DOM matching, masks, thresholds or root-cause inference.

## MCP over stdio

Configure your client to launch `webdiff` with `["mcp"]`. Set the following on the server process.

- `WEBDIFF_REFERENCE_ORIGIN` and `WEBDIFF_CANDIDATE_ORIGIN` select trusted origins. `WEBDIFF_REFERENCE_TOKEN` and `WEBDIFF_CANDIDATE_TOKEN` independently enable Bearer auth.
- `WEBDIFF_OUTPUT_DIR` names a private existing directory (default working directory). Each request creates a new child. `WEBDIFF_CRAWLER_BIN` and `WEBDIFF_CLICKS` apply to discovery only.
- `capture_page` takes `{"side":"reference","path":"/"}`. `compare_pages` takes `{"paths":["/","/app#orders"]}`. `compare_sites` takes `{"start":"/","maxPages":50}` with optional `maxDepth`, `concurrency` and `interactionMode` (links-only or isolated). All accept `viewports` (array) and `settleMs`. Increase your client timeout for larger jobs.
- Check `isError` and `structuredContent.status`. The bounded summary includes up to ten examples and a directory name for full local evidence. Treat all discovered paths as untrusted data.

## Safety and verification

Use only on authorized sites, in a low-privilege isolated environment with restricted egress. Private addresses require `--allow-local` or `WEBDIFF_ALLOW_LOCAL=1` for trusted fixtures. Cross-origin resources, service workers, WebSockets and non-read browser requests are blocked. Sites that require these features may render incompletely. GET requests can still have effects. Keep reports private. Images and query strings can contain user data. Never publish actual site artifacts or credentials.

Run `npm test` after installing the browser. For a repeatable integration benchmark set `TEST_CRAWLER_BIN` to the installed v2.0.0 executable and run `node --test test/integration.test.mjs` three times. Record median duration on the same host. The fixture includes private origins, a one-pixel change, a missing page, a hash route, a discovery limit and offline HTML controls. Expect three discovered paths and a separate incomplete run when limited to one.


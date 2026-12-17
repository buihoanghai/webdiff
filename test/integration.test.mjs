import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
async function serve(t, fn) {
	const s = http.createServer(fn);
	s.listen(0, "127.0.0.1");
	await once(s, "listening");
	t.after(() => s.close());
	return "http://127.0.0.1:" + s.address().port;
}
async function mcp(t, env) {
	const c = new Client({ name: "test", version: "1.0.0" });
	t.after(() => c.close());
	await c.connect(
		new StdioClientTransport({
			command: process.execPath,
			args: ["dist/cli.js", "mcp"],
			env,
		}),
	);
	return c;
}
const exec = promisify(execFile);

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { union } from "../dist/inventory.js";
import { report } from "../dist/report.js";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
test("side-only routes and inert report paths", () => {
	assert.deepEqual(
		union(["/", "/#x"], ["/", "/y"]).map((x) => x.source),
		["both", "reference", "candidate"],
	);
	assert.ok(
		!report({
			summary: {},
			rows: [{ path: "</h2><img onerror=alert(1)>" }],
		}).includes("<img onerror"),
	);
});
test("authenticated capture and exact CLI and MCP comparisons", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "visual-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	async function site(token, changed) {
		return serve(t, (req, res) => {
			if (req.headers.authorization !== "Bearer " + token) {
				res.writeHead(401);
				res.end();
				return;
			}
			res.setHeader("content-type", "text/html");
			if (req.url === "/missing") {
				res.writeHead(404);
				res.end();
				return;
			}
			const diff = changed && req.url === "/change";
			res.end(
				"<style>body{margin:0}div{width:1px;height:1px;background:" +
					(diff ? "#010000" : "#000") +
					'}</style><div></div><a href="/change">change</a><a href="/#fragment">hash</a>',
			);
		});
	}
	const env = {
		WEBDIFF_OUTPUT_DIR: dir,
		WEBDIFF_REFERENCE_TOKEN: "synthetic-left",
		WEBDIFF_CANDIDATE_TOKEN: "synthetic-right",
		WEBDIFF_ALLOW_LOCAL: "1",
	};
	const left = await site(env.WEBDIFF_REFERENCE_TOKEN, false),
		right = await site(env.WEBDIFF_CANDIDATE_TOKEN, true);
	env.WEBDIFF_REFERENCE_ORIGIN = left;
	env.WEBDIFF_CANDIDATE_ORIGIN = right;
	if (process.env.TEST_CRAWLER_BIN)
		env.WEBDIFF_CRAWLER_BIN = process.env.TEST_CRAWLER_BIN;
	const c = await mcp(t, env);
	assert.deepEqual((await c.listTools()).tools.map((x) => x.name).sort(), [
		"capture_page",
		"compare_pages",
		"compare_sites",
	]);
	const call = (name, args) =>
		c.callTool({
			name,
			arguments: { settleMs: 10, viewports: ["mobile"], ...args },
		});
	assert.equal(
		(await call("capture_page", { path: "/" })).structuredContent?.status,
		"CAPTURED",
	);
	assert.equal(
		(await call("capture_page", { path: "//example.test" })).isError,
		true,
	);
	const r = await call("compare_pages", {
		paths: ["/", "/change", "/missing"],
	});
	assert.equal(r.structuredContent?.status, "ERROR", JSON.stringify(r));
	const read = (name) =>
		readFileSync(join(dir, r.structuredContent.directory, name), "utf8");
	const data = JSON.parse(read("results.json"));
	assert.deepEqual(
		data.rows.map((x) => x.status),
		["SAME", "DIFF", "ERROR"],
	);
	assert.equal(data.rows[1].full.changed, 1);
	assert.equal(data.rows[1].screen.changed, 1);
	for (const key of ["synthetic-left", "synthetic-right"])
		assert.ok(
			![read("results.json"), read("index.html"), JSON.stringify(r)]
				.join("")
				.includes(key),
		);
	const b = await chromium.launch();
	try {
		const page = await b.newPage();
		await page.goto(
			pathToFileURL(join(dir, r.structuredContent.directory, "index.html"))
				.href,
		);
		await page.locator("select").first().selectOption("DIFF");
		assert.equal(await page.locator("article:visible").count(), 1);
		await page.locator("article:visible summary").nth(1).click();
		await page.locator("article:visible input").first().fill("30");
		assert.ok(
			await page
				.locator("article:visible img")
				.first()
				.evaluate((img) => img.naturalWidth === 390),
		);
	} finally {
		await b.close();
	}
	const cli = (path) =>
		exec(
			process.execPath,
			[
				"dist/cli.js",
				"compare",
				left,
				right,
				"--allow-local",
				"--reference-token-env",
				"WEBDIFF_REFERENCE_TOKEN",
				"--candidate-token-env",
				"WEBDIFF_CANDIDATE_TOKEN",
				"--path",
				path,
				"--output",
				join(dir, "run-" + path.slice(1)),
				"--settle-ms",
				"10",
			],
			{ env: { ...process.env, ...env } },
		);
	assert.equal(JSON.parse((await cli("/")).stdout).checks, 2);
	await assert.rejects(
		cli("/change"),
		(e) => e.code === 1 && JSON.parse(e.stdout).differences === 2,
	);
	await assert.rejects(
		cli("/missing"),
		(e) => e.code === 2 && JSON.parse(e.stdout).errors === 2,
	);
	if (env.WEBDIFF_CRAWLER_BIN) {
		const sites = await call("compare_sites", {});
		assert.equal(sites.structuredContent?.pages, 3, JSON.stringify(sites));
		assert.equal(sites.structuredContent.status, "DIFF");
		const truncated = await call("compare_sites", { maxPages: 1 });
		assert.equal(truncated.structuredContent?.status, "ERROR");
		assert.equal(truncated.structuredContent.complete, false);
	}
});

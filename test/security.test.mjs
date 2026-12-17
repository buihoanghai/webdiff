import { test } from "node:test";
import assert from "node:assert/strict";
import { safeURL, localCheck, session } from "../dist/browser.js";
import http from "node:http";
import { once } from "node:events";
test("private networks and reflected credentials", () => {
	for (const ip of [
		"127.0.0.1",
		"::ffff:10.0.0.1",
		"169.254.169.254",
		"::1",
		"fc00::1",
	])
		assert.ok(localCheck(ip));
	const a = { origin: "https://example.test", token: "fake-token" };
	for (const path of ["/#fake-token", "/?a=fake%2Dtoken", "//second.test"])
		assert.equal(safeURL(a.origin + path, a), undefined);
});
test("redirects never reach another origin", async (t) => {
	let leaks = 0,
		auth;
	async function server(f) {
		const s = http.createServer(f);
		s.listen(0, "127.0.0.1");
		await once(s, "listening");
		t.after(() => s.close());
		return "http://127.0.0.1:" + s.address().port;
	}
	const next = await server((_r, res) => {
		leaks++;
		res.end();
	});
	const origin = await server((r, res) => {
		auth = r.headers.authorization;
		res.writeHead(302, { Location: next });
		res.end();
	});
	await assert.rejects(session({ origin }));
	const b = await session({ origin, token: "test-fixture", local: true });
	t.after(() => b.close());
	const page = await b.open();
	await assert.rejects(page.goto(origin, { timeout: 5000 }));
	assert.equal(auth, "Bearer test-fixture");
	assert.equal(leaks, 0);
});

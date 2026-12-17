import sharp from "sharp";
import { test } from "node:test";
import assert from "node:assert/strict";
import { compare } from "../dist/diff.js";
test("byte precision and union of dimensions", async () => {
	function pic(width, height, r = 0) {
		const data = Buffer.alloc(width * height * 3);
		data[0] = r;
		return sharp(data, { raw: { width, height, channels: 3 } })
			.png()
			.toBuffer();
	}
	const a = await pic(2, 3);
	assert.equal((await compare(a, a)).changed, 0);
	assert.equal((await compare(a, await pic(2, 3, 1))).changed, 1);
	const d = await compare(a, await pic(3, 2));
	assert.equal(d.changed, 4);
	assert.equal(d.total, 8);
});

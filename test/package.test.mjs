import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("CLI has a node shebang", () =>
	assert.match(readFileSync("dist/cli.js", "utf8"), /^#!.*node/));

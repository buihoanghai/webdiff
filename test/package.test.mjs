import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("MCP and npm identities agree", () => {
	const pkg = JSON.parse(readFileSync("package.json")),
		server = JSON.parse(readFileSync("server.json"));
	assert.equal(pkg.mcpName, server.name);
	assert.equal(server.version, pkg.version);
	assert.equal(server.packages[0].identifier, pkg.name);
	assert.equal(server.packages[0].version, pkg.version);
	assert.equal(server.packages[0].transport.type, "stdio");
	assert.equal(server.packages[0].packageArguments[0].value, "mcp");
});
test("CLI has a node shebang", () =>
	assert.match(readFileSync("dist/cli.js", "utf8"), /^#!.*node/));

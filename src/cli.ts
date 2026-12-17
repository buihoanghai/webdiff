#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
if (process.argv[2] === "install-browser") {
	const require = createRequire(import.meta.url);
	execFileSync(
		process.execPath,
		[
			join(dirname(require.resolve("playwright/package.json")), "cli.js"),
			"install",
			"chromium",
			"--only-shell",
		],
		{ stdio: "inherit" },
	);
} else {
	try {
		await (await import("./main.js")).main();
	} catch {
		console.error(
			"Invalid input or unavailable target. See --help and check browser installation.",
		);
		process.exitCode = 2;
	}
}

import { parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { originOf, secret, type Access } from "./browser.js";
import { batch, settings } from "./batch.js";
export function access(
	url: string,
	local: boolean,
	key?: string,
	isolated = false,
): Access {
	const origin = originOf(url);
	const token = secret(key);
	return {
		origin,
		local,
		token,
		clicks:
			isolated && process.env.WEBDIFF_CLICKS
				? JSON.parse(process.env.WEBDIFF_CLICKS)
				: undefined,
	};
}
export function route(url: string) {
	const u = new URL(url);
	return u.pathname + u.search + u.hash;
}
export async function main() {
	const [command, ...args] = process.argv.slice(2);
	if (!command || command === "--help")
		return console.log(
			"webdiff install-browser | capture URL | compare REFERENCE CANDIDATE [--path PATH] [--viewport desktop,mobile] [--output NEW_DIR] [--reference-token-env NAME] [--candidate-token-env NAME] [--max-pages N] [--allow-local] | mcp",
		);
	if (command === "mcp" && !args.length)
		return (await import("./mcp.js")).serve();
	const str = { type: "string" } as const,
		bool = { type: "boolean" } as const;
	const { values: v, positionals: p } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			"reference-token-env": str,
			"candidate-token-env": str,
			output: str,
			"allow-local": bool,
			path: { ...str, multiple: true },
			viewport: str,
			"settle-ms": str,
			"max-depth": str,
			"max-pages": str,
			concurrency: str,
			isolated: bool,
		},
	});
	const compare = command === "compare";
	if (compare ? p.length !== 2 : command !== "capture" || p.length !== 1)
		throw Error();
	const local = !!v["allow-local"],
		ref = access(p[0], local, v["reference-token-env"], v.isolated);
	const candidate = compare
		? access(p[1], local, v["candidate-token-env"], v.isolated)
		: undefined;
	const start = route(p[0]);
	if (
		(compare && start !== route(p[1])) ||
		(v.path && start !== "/") ||
		(!compare && v.path) ||
		(v.isolated && (v.path || !compare || !ref.clicks)) ||
		[v["reference-token-env"], v["candidate-token-env"]].includes("-")
	)
		throw Error();
	const n = (s?: string) => (s === undefined ? undefined : Number(s));
	const options = settings.parse({
		viewports: v.viewport?.split(","),
		settleMs: n(v["settle-ms"]),
		maxDepth: n(v["max-depth"]),
		maxPages: n(v["max-pages"]),
		concurrency: n(v.concurrency),
		interactionMode: v.isolated ? "isolated" : "links-only",
	});
	const output = resolve(v.output ?? "webdiff-" + randomUUID());
	const result = await batch({
		output,
		reference: ref,
		candidate,
		paths: compare ? v.path : [start],
		start,
		options,
	});
	console.log(JSON.stringify({ ...result.summary, output }));
	process.exitCode =
		result.summary.status === "ERROR"
			? 2
			: result.summary.status === "DIFF"
				? 1
				: 0;
}

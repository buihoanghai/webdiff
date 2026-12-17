import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";
import { safeURL, type Access } from "./browser.js";
export const traversal = z.strictObject({
	maxPages: z.int().min(1).max(1000).optional(),
	maxDepth: z.int().min(0).max(50).optional(),
	settleMs: z.int().min(0).max(5000).optional(),
	concurrency: z.int().min(1).max(8).optional(),
	interactionMode: z.enum(["links-only", "isolated"]).optional(),
});
type Options = z.infer<typeof traversal>;
const inventory = z.object({
	schemaVersion: z.literal(1),
	complete: z.boolean(),
	discovered: z.int(),
	urls: z
		.array(
			z.object({
				path: z.string(),
				status: z.int().nullable(),
				error: z.string().optional(),
			}),
		)
		.min(1)
		.max(1000),
	errors: z.array(z.string().regex(/^[A-Z_]+$/)),
});
export function checked(s: string, a: Access) {
	if (
		!s.startsWith("/") ||
		s.startsWith("//") ||
		safeURL(new URL(s, a.origin).href, a) !== s
	)
		throw Error("INVALID_PATH");
	return s;
}
export function union(left: string[], right: string[]) {
	const a = new Set(left),
		b = new Set(right);
	return [...new Set([...a, ...b])]
		.sort()
		.map((path) => ({
			path,
			source: a.has(path) ? (b.has(path) ? "both" : "reference") : "candidate",
		}));
}
export async function crawl(
	a: Access,
	start: string,
	options: Options,
	signal?: AbortSignal,
) {
	const env: Record<string, string> = { CRAWL_ORIGIN: a.origin };
	if (a.local) env.CRAWL_ALLOW_LOCAL = "1";
	if (a.token) env.CRAWL_TOKEN = a.token;
	if (a.clicks) env.CRAWL_CLICKS = JSON.stringify(a.clicks);
	const client = new Client({ name: "webdiff", version: "1.0.0" });
	const transport = new StdioClientTransport({
		command: process.env.WEBDIFF_CRAWLER_BIN ?? "crawl",
		args: ["mcp"],
		env,
		stderr: "ignore",
	});
	try {
		await client.connect(transport);
		const server = client.getServerVersion();
		if (server?.name !== "crawling-website" || server.version !== "2.0.0")
			throw Error("UNSUPPORTED_CRAWLER");
		const r = await client.callTool(
			{
				name: "discover_urls",
				arguments: { ...options, url: a.origin + checked(start, a) },
			},
			undefined,
			{ timeout: 200000, signal },
		);
		if (r.isError) throw Error("CRAWL_FAILED");
		const data = inventory.parse(r.structuredContent);
		const paths = data.urls.map((row) => checked(row.path, a));
		if (
			new Set(paths).size !== data.discovered ||
			paths.length !== data.discovered ||
			!paths.includes(start)
		)
			throw Error("INVALID_INVENTORY");
		return {
			paths,
			complete:
				data.complete &&
				!data.errors.length &&
				data.urls.every(
					(r) =>
						!r.error && r.status !== null && r.status >= 200 && r.status < 300,
				),
		};
	} finally {
		await client.close();
	}
}

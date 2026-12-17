import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { batch, settings } from "./batch.js";
import { access } from "./main.js";
const path = z.string().max(4096).startsWith("/");
const direct = settings.pick({ viewports: true, settleMs: true });
const capture = direct.extend({
	side: z.enum(["reference", "candidate"]).default("reference"),
	path,
});
const pages = direct.extend({ paths: z.array(path).min(1).max(1000) });
const sites = settings.extend({ start: path.default("/") });
const result = z.object({
	status: z.enum(["SAME", "DIFF", "ERROR", "CAPTURED"]),
	pages: z.number(),
	checks: z.number(),
	errors: z.number(),
	differences: z.number(),
	complete: z.boolean(),
	directory: z.string(),
	examples: z.array(
		z.object({
			path: z.string(),
			status: z.string(),
			viewport: z.string(),
			changed: z.number().optional(),
			error: z.string().optional(),
		}),
	),
});
export async function serve() {
	const server = new McpServer({ name: "webdiff", version: "1.0.0" });
	async function execute(
		opts:
			| z.infer<typeof capture>
			| z.infer<typeof pages>
			| z.infer<typeof sites>,
		signal: AbortSignal,
	) {
		try {
			const env = process.env;
			const side = (name: "reference" | "candidate") => {
				const prefix = "WEBDIFF_" + name.toUpperCase();
				const token = prefix + "_TOKEN";
				return access(
					env[prefix + "_ORIGIN"] ?? "",
					env.WEBDIFF_ALLOW_LOCAL === "1",
					token in env ? token : undefined,
					"start" in opts && opts.interactionMode === "isolated",
				);
			};
			const directory = "webdiff-" + randomUUID();
			const output = resolve(env.WEBDIFF_OUTPUT_DIR ?? ".", directory);
			const options =
				"start" in opts
					? settings.parse(
							Object.fromEntries(
								Object.entries(opts).filter(([key]) => key !== "start"),
							),
						)
					: { settleMs: opts.settleMs, viewports: opts.viewports };
			const data = await batch({
				output,
				signal,
				options,
				reference: side("side" in opts ? opts.side : "reference"),
				candidate: "side" in opts ? undefined : side("candidate"),
				paths:
					"path" in opts
						? [opts.path]
						: "paths" in opts
							? opts.paths
							: undefined,
				start: "start" in opts ? opts.start : undefined,
			});
			const summary = {
				...data.summary,
				directory,
				examples: data.rows
					.filter((r) => r.status === "DIFF" || r.status === "ERROR")
					.slice(0, 10)
					.map((r) => ({
						path: r.path,
						status: r.status,
						viewport: r.viewport,
						changed: r.full?.changed,
						error: r.error,
					})),
			};
			return {
				structuredContent: summary,
				content: [{ type: "text" as const, text: JSON.stringify(summary) }],
			};
		} catch {
			return {
				isError: true,
				content: [
					{ type: "text" as const, text: "Comparison refused or unavailable" },
				],
			};
		}
	}
	server.registerTool(
		"capture_page",
		{
			description:
				"Capture a path on one configured origin. Save PNG files in a new private report.",
			inputSchema: capture,
			outputSchema: result,
		},
		(o, e) => execute(o, e.signal),
	);
	server.registerTool(
		"compare_pages",
		{
			description:
				"Compare explicit paths on both configured origins. Inspect status and local results.json.",
			inputSchema: pages,
			outputSchema: result,
		},
		(o, e) => execute(o, e.signal),
	);
	server.registerTool(
		"compare_sites",
		{
			description:
				"Discover both sites over MCP and compare the union. Incomplete discovery fails the check.",
			inputSchema: sites,
			outputSchema: result,
		},
		(o, e) => execute(o, e.signal),
	);
	await server.connect(new StdioServerTransport());
}

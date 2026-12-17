import { report } from "./report.js";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { session, type Access } from "./browser.js";
import { capture, type Size } from "./capture.js";
import { compare } from "./diff.js";
import { union, crawl, checked, traversal } from "./inventory.js";
import { z } from "zod";
export const settings = traversal.extend({
	viewports: z
		.array(z.enum(["desktop", "mobile"]))
		.min(1)
		.max(2)
		.optional(),
});
type Options = z.infer<typeof settings>;
type Status = "SAME" | "DIFF" | "ERROR" | "CAPTURED";
type Metric = Omit<Awaited<ReturnType<typeof compare>>, "png">;
type Row = {
	path: string;
	source: string;
	viewport: Size;
	status: Status;
	id: string;
	reference?: string;
	candidate?: string;
	error?: string;
	full?: Metric;
	screen?: Metric;
};
type Request = {
	reference: Access;
	candidate?: Access;
	paths?: string[];
	start?: string;
	options: Options;
	output: string;
	signal?: AbortSignal;
};
export type Proof = {
	schemaVersion: 1;
	summary: {
		status: Status;
		pages: number;
		checks: number;
		differences: number;
		errors: number;
		complete: boolean;
	};
	rows: Row[];
};
function errorCode(e: unknown) {
	return e instanceof Error &&
		/^(HTTP_[0-9]+|INCOMPLETE_RENDER|TARGET_DENIED|AUTH_REDIRECT|NOT_HTML|PAGE_TOO_LARGE)$/.test(
			e.message,
		)
		? e.message
		: "CAPTURE_FAILED";
}
export async function batch(req: Request) {
	const {
		reference: a,
		candidate: b,
		paths,
		start = "/",
		output,
		options,
		signal,
	} = req;
	const write = (name: string, data: Buffer | string) =>
		writeFileSync(join(output, name), data, { mode: 0o600, flag: "wx" });
	const rows: Row[] = [];
	const views = new Set(options.viewports ?? (["desktop", "mobile"] as const));
	let selected: { path: string; source: string }[],
		complete = true;
	if (paths) {
		selected = [...new Set(paths)].map((path) => ({
			path,
			source: "explicit",
		}));
	} else {
		if (!b) throw Error("MISSING_TARGET");
		const left = await crawl(a, start, optionsForDiscovery(options), signal);
		const right = await crawl(b, start, optionsForDiscovery(options), signal);
		complete = left.complete && right.complete;
		selected = union(left.paths, right.paths);
	}
	if (!selected.length || selected.length > 2000) throw Error("INVALID_LIST");
	for (const { path } of selected) {
		checked(path, a);
		if (b) checked(path, b);
	}
	mkdirSync(output, { mode: 0o700 });
	const left = await session(a);
	let right: typeof left | undefined;
	const cancel = () => {
		void left.close();
		void right?.close();
	};
	signal?.addEventListener("abort", cancel, { once: true });
	try {
		if (b) right = await session(b);
		for (const { path, source } of selected)
			for (const viewport of views) {
				if (signal?.aborted) throw Error("CANCELLED");
				const id = String(rows.length + 1).padStart(4, "0");
				const row: Row = { path, source, id, viewport, status: "ERROR" };
				rows.push(row);
				async function get(
					browser: typeof left,
					access: Access,
					side: "reference" | "candidate",
				) {
					try {
						const r = await capture(
							browser,
							access,
							path,
							viewport,
							options.settleMs,
						);
						checked(r.finalPath, a);
						if (b) checked(r.finalPath, b);
						for (const mode of ["screen", "full"] as const)
							write([id, side, mode + ".png"].join("-"), r[mode]);
						row[side] = r.finalPath;
						return r;
					} catch (e) {
						row.error = [row.error, side + " " + errorCode(e)]
							.filter(Boolean)
							.join(", ");
						return undefined;
					}
				}
				const l = await get(left, a, "reference");
				const r = b && right ? await get(right, b, "candidate") : undefined;
				if (!l || row.error) continue;
				if (!r) {
					row.status = "CAPTURED";
					continue;
				}
				try {
					for (const mode of ["screen", "full"] as const) {
						const { png, ...metric } = await compare(l[mode], r[mode]);
						row[mode] = metric;
						write(id + "-diff-" + mode + ".png", png);
					}
					row.status =
						row.full?.changed ||
						row.screen?.changed ||
						source === "reference" ||
						source === "candidate" ||
						l.finalPath !== r.finalPath
							? "DIFF"
							: "SAME";
				} catch {
					row.error = "COMPARISON_FAILED";
				}
			}
	} finally {
		signal?.removeEventListener("abort", cancel);
		await left.close();
		await right?.close();
	}
	const differences = rows.filter((r) => r.status === "DIFF").length,
		errors = rows.filter((r) => r.status === "ERROR").length;
	const result: Proof = {
		schemaVersion: 1,
		summary: {
			status:
				errors || !complete
					? "ERROR"
					: differences
						? "DIFF"
						: b
							? "SAME"
							: "CAPTURED",
			pages: selected.length,
			checks: rows.length,
			differences,
			errors,
			complete,
		},
		rows,
	};
	write("results.json", JSON.stringify(result, null, 2));
	write("index.html", report(result));
	return result;
}
function optionsForDiscovery({ viewports: _, ...rest }: Options) {
	return rest;
}

import { safeURL, validate, type Access, type session } from "./browser.js";
export const sizes = {
	desktop: { width: 1356, height: 954 },
	mobile: { width: 390, height: 844 },
};
export type Size = keyof typeof sizes;
export async function capture(
	browser: Awaited<ReturnType<typeof session>>,
	access: Access,
	path: string,
	viewport: Size,
	settleMs = 350,
) {
	const url = new URL(path, access.origin).href;
	validate(access, url);
	const page = await browser.open(sizes[viewport]);
	try {
		page.setDefaultTimeout(15000);
		let resourceError = false;
		page.on("requestfailed", (r) => {
			if (["image", "stylesheet", "font", "script"].includes(r.resourceType()))
				resourceError = true;
		});
		page.on("response", (r) => {
			if (
				r.status() >= 400 &&
				["image", "stylesheet", "font", "script"].includes(
					r.request().resourceType(),
				)
			)
				resourceError = true;
		});
		const response = await page.goto(url, {
			waitUntil: "domcontentloaded",
			timeout: 30000,
		});
		if (!response?.ok()) throw Error("HTTP_" + (response?.status() ?? 0));
		if (!/html/i.test(response.headers()["content-type"] ?? ""))
			throw Error("NOT_HTML");
		await page.waitForTimeout(settleMs);
		await page.evaluate(async () => {
			for (const img of document.images) img.loading = "eager";
			await Promise.race([
				Promise.all([
					document.fonts.ready,
					...Array.from(document.images, (img) => img.decode()),
				]),
				new Promise((_, reject) => setTimeout(() => reject(Error()), 10000)),
			]);
		});
		const finalPath = safeURL(page.url(), access);
		if (!finalPath) throw Error("TARGET_DENIED");
		if (
			access.token &&
			path !== finalPath &&
			/\/(login|sign-in|signin|auth)([/?#]|$)/i.test(finalPath)
		)
			throw Error("AUTH_REDIRECT");
		const area = await page.evaluate(
			() =>
				document.documentElement.scrollWidth *
				document.documentElement.scrollHeight,
		);
		if (area > 24000000) throw Error("PAGE_TOO_LARGE");
		const opts = {
			animations: "disabled",
			caret: "hide",
			type: "png",
			timeout: 15000,
		} as const;
		const screen = await page.screenshot(opts);
		const full = await page.screenshot({ ...opts, fullPage: true });
		if (resourceError || safeURL(page.url(), access) !== finalPath)
			throw Error("INCOMPLETE_RENDER");
		return { screen, full, finalPath, status: response.status() };
	} finally {
		await page
			.context()
			.close()
			.catch(() => {});
	}
}

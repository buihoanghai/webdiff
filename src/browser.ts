import { chromium, type Browser } from "playwright";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { readFileSync } from "node:fs";
export type Access = {
	origin: string;
	token?: string;
	local?: boolean;
	clicks?: string[];
};
export function originOf(raw: string) {
	const u = new URL(raw);
	if (
		!["http:", "https:"].includes(u.protocol) ||
		u.username ||
		u.password ||
		u.href.length > 4096 ||
		u.pathname.startsWith("//")
	)
		throw Error("INVALID_TARGET");
	return u.origin;
}
export function secret(name?: string) {
	if (name === undefined) return;
	const value =
		name === "-" ? readFileSync(0, "utf8").trim() : process.env[name];
	if (!value || !/^[A-Za-z0-9._~+/-]+=*$/.test(value))
		throw Error("INVALID_TOKEN");
	return value;
}
export function localCheck(addr: string) {
	const ip = ipaddr.process(addr);
	return (
		ip.range() !== "unicast" ||
		(ip.kind() === "ipv6" && !ip.match(ipaddr.parse("2000::"), 3))
	);
}
export function validate(a: Access, url: string) {
	if (
		originOf(url) !== a.origin ||
		(a.token &&
			(url.includes(a.token) || decodeURIComponentSafe(url).includes(a.token)))
	)
		throw Error("TARGET_DENIED");
}
function decodeURIComponentSafe(s: string) {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
}
export function safeURL(s: string, a: Access) {
	try {
		validate(a, s);
		const u = new URL(s);
		return u.pathname + u.search + u.hash;
	} catch {
		return undefined;
	}
}
// Resolve once. Only the selected origin is reachable even when Chromium follows redirects.
async function pinnedProxy(a: Access) {
	const u = new URL(a.origin);
	const host = u.hostname.replace(/^\[|\]$/g, "");
	const port = Number(u.port || (u.protocol === "https:" ? 443 : 80));
	const ips = await lookup(host, { all: true, verbatim: false });
	if (
		!ips.length ||
		(ips.some((i) => localCheck(i.address)) && !a.local) ||
		["metadata.google.internal", "instance-data"].includes(host) ||
		ips.some((i) => ipaddr.process(i.address).range() === "linkLocal")
	)
		throw Error("ADDRESS_DENIED");
	if (
		a.token &&
		u.protocol === "http:" &&
		!ips.every((i) => ipaddr.process(i.address).range() === "loopback")
	)
		throw Error("HTTPS_REQUIRED");
	const ip = ips[0].address;
	const sockets = new Set<net.Socket>();
	function watch(s: net.Socket) {
		sockets.add(s);
		s.on("close", () => sockets.delete(s));
		s.on("error", () => s.destroy());
	}
	const proxy = http.createServer((req, res) => {
		try {
			if (
				u.protocol !== "http:" ||
				!req.url ||
				originOf(req.url) !== a.origin ||
				req.headers.host !== u.host
			)
				throw Error();
			const dst = new URL(req.url);
			const headers = { ...req.headers };
			delete headers["proxy-authorization"];
			delete headers["proxy-connection"];
			const remote = http.request(
				{
					host: ip,
					port,
					method: req.method,
					path: dst.pathname + dst.search,
					headers,
					agent: false,
					timeout: 30000,
				},
				(reply) => {
					res.writeHead(reply.statusCode ?? 502, reply.headers);
					reply.pipe(res);
				},
			);
			remote.on("timeout", () => remote.destroy());
			remote.on("error", () => res.destroy());
			remote.on("socket", watch);
			res.on("close", () => remote.destroy());
			req.pipe(remote);
		} catch {
			res.destroy();
		}
	});
	proxy.on("connection", watch);
	proxy.on("connect", (req, client, head) => {
		if (u.protocol !== "https:" || req.url !== u.hostname + ":" + port) {
			client.destroy();
			return;
		}
		const tunnel = net.connect(port, ip, () => {
			client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
			if (head.length) tunnel.write(head);
			client.pipe(tunnel).pipe(client);
		});
		watch(tunnel);
		client.on("close", () => tunnel.destroy());
		tunnel.on("close", () => client.destroy());
	});
	proxy.listen(0, "127.0.0.1");
	await once(proxy, "listening");
	return {
		server: "http://127.0.0.1:" + (proxy.address() as net.AddressInfo).port,
		stop() {
			for (const sock of sockets) sock.destroy();
			proxy.close();
		},
	};
}
export async function session(a: Access) {
	const proxy = await pinnedProxy(a);
	let browser: Browser;
	try {
		browser = await chromium.launch({
			proxy: { server: proxy.server, bypass: "<-loopback>" },
			env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" },
			args: [
				"--disable-quic",
				"--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
			],
		});
	} catch {
		proxy.stop();
		throw Error("BROWSER_UNAVAILABLE");
	}
	async function open(viewport = { width: 1356, height: 954 }) {
		const ctx = await browser.newContext({
			viewport,
			deviceScaleFactor: 1,
			reducedMotion: "reduce",
			serviceWorkers: "block",
			acceptDownloads: false,
			locale: "en-US",
			timezoneId: "UTC",
		});
		try {
			await ctx.route("**/*", async (route) => {
				const r = route.request();
				if (
					!safeURL(r.url(), a) ||
					!["GET", "HEAD", "OPTIONS"].includes(r.method())
				)
					return route.abort();
				const headers = r.headers();
				if (a.token) headers.authorization = "Bearer " + a.token;
				await route.continue({ headers }).catch(() => {});
			});
			await ctx.routeWebSocket(/.*/, (socket) => socket.close());
			return await ctx.newPage();
		} catch (err) {
			await ctx.close();
			throw err;
		}
	}
	return {
		open,
		async close() {
			proxy.stop();
			await browser.close().catch(() => {});
		},
	};
}

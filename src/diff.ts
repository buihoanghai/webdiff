import sharp from "sharp";
const rgb = (png: Buffer) =>
	sharp(png, { limitInputPixels: 24000000 })
		.toColourspace("srgb")
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
export async function compare(a: Buffer, b: Buffer) {
	const [l, r] = await Promise.all([rgb(a), rgb(b)]);
	const { width: w, height: h } = l.info,
		{ width: x, height: y } = r.info;
	const width = Math.max(w, x),
		height = Math.max(h, y);
	if (width * height > 24000000) throw Error("PAGE_TOO_LARGE");
	const out = Buffer.alloc(width * height * 3);
	let changed = 0,
		total = 0;
	for (let row = 0; row < height; row++)
		for (let col = 0; col < width; col++) {
			const i = (row * w + col) * 3,
				j = (row * x + col) * 3,
				k = (row * width + col) * 3;
			const left = row < h && col < w,
				right = row < y && col < x;
			if (!left && !right) continue;
			total++;
			if (
				left !== right ||
				l.data[i] !== r.data[j] ||
				l.data[i + 1] !== r.data[j + 1] ||
				l.data[i + 2] !== r.data[j + 2]
			) {
				out[k] = 255;
				out[k + 2] = 90;
				changed++;
			} else
				out.fill(
					170 + Math.floor((l.data[i] + l.data[i + 1] + l.data[i + 2]) / 9),
					k,
					k + 3,
				);
		}
	return {
		reference: [w, h],
		candidate: [x, y],
		changed,
		total,
		ratio: changed / total,
		png: await sharp(out, { raw: { width, height, channels: 3 } })
			.png()
			.toBuffer(),
	};
}

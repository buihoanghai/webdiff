import type { Proof } from "./batch.js";
const escapeHtml = (s: string) =>
	s
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
const head = `<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'">
<title>WebDiff · Visual comparison</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f9;color:#15263a;font:16px/1.55 system-ui}main{margin:auto;max-width:1440px;padding:1.8rem 4%}header{display:flex;justify-content:space-between;align-items:center}h1{font-size:26px;margin:0}a{color:#075ab4}nav{position:sticky;top:0;z-index:2;background:#f4f6f9;padding:1rem 0;display:flex;flex-wrap:wrap;gap:8px}input,select{font:inherit;background:white;border:1px solid #b7c6d7;border-radius:6px;padding:.4rem}article{background:white;padding:1.2rem;margin:0 0 1.2rem;border:1px solid #d0dce8;border-radius:10px;overflow-wrap:anywhere}h2{font-size:18px;margin:0 0 .8rem}b{font-size:13px;padding:.25rem .5rem;border-radius:4px;background:#dff8ea;color:#116047}article[data-status=DIFF] b{background:#ffecbd;color:#684300}article[data-status=ERROR] b{background:#ffe0e5;color:#a01131}
summary{padding:.65rem 0;cursor:pointer}img{width:100%;display:block;border:1px solid #dae2ea}figure{margin:0;min-width:0}figcaption{font-size:14px;font-weight:600;padding:.4rem 0}.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}.overlay{display:grid;align-items:start}.overlay img{grid-area:1/1}.overlay img+img{clip-path:inset(0 0 0 var(--position,50%))}input[type=range]{width:100%}
</style><main><header><h1>WebDiff</h1><a href="results.json">View JSON</a></header>`;
export function report(proof: Proof) {
	const s = proof.summary;
	let html =
		head +
		"<p><strong>" +
		s.status +
		"</strong> · " +
		s.pages +
		" paths · " +
		s.checks +
		" checks · " +
		s.differences +
		" differences · " +
		s.errors +
		" capture errors" +
		(s.complete ? "" : " · Discovery incomplete") +
		"</p>" +
		'<nav><input type="search" aria-label="Filter paths" placeholder="Filter paths"><select aria-label="Result"><option value="">All results</option><option>DIFF</option><option>ERROR</option><option>SAME</option><option>CAPTURED</option></select><select aria-label="Viewport"><option value="">All viewports</option><option>desktop</option><option>mobile</option></select></nav>';
	for (const r of proof.rows) {
		html +=
			'<article data-status="' +
			r.status +
			'" data-size="' +
			r.viewport +
			'"><h2><b>' +
			r.status +
			"</b> " +
			escapeHtml(r.path) +
			"</h2>" +
			r.viewport +
			" · " +
			r.source +
			" · " +
			escapeHtml(r.error ?? "") +
			"<div>Reference " +
			escapeHtml(r.reference ?? "—") +
			" · Candidate " +
			escapeHtml(r.candidate ?? "—") +
			"</div>";
		for (const mode of ["screen", "full"] as const) {
			const metric = r[mode];
			const img = (side: string) =>
				'<img loading="lazy" alt="' +
				side +
				'" src="' +
				r.id +
				"-" +
				side +
				"-" +
				mode +
				'.png">';
			const figure = (side: string) =>
				"<figure><figcaption>" +
				side +
				"</figcaption>" +
				img(side) +
				"</figure>";
			html +=
				"<details" +
				(mode === "screen" ? " open" : "") +
				"><summary>" +
				(mode === "screen" ? "Viewport" : "Full page") +
				(metric
					? " · " +
						metric.changed +
						" / " +
						metric.total +
						" changed pixels · " +
						metric.reference.join("×") +
						" → " +
						metric.candidate.join("×")
					: "") +
				'</summary><div class="pair">' +
				(r.reference ? figure("reference") : "") +
				(r.candidate ? figure("candidate") : "") +
				"</div>";
			if (metric)
				html +=
					'<details><summary>Overlay slider</summary><input type="range" aria-label="Reference share" value="50"><div class="overlay">' +
					img("reference") +
					img("candidate") +
					"</div></details><details><summary>Changed pixels</summary>" +
					figure("diff") +
					"</details>";
			html += "</details>";
		}
		html += "</article>";
	}
	return (
		html +
		`</main><script>
const [search,state,size]=document.querySelector('nav').children;
document.querySelector('nav').oninput=()=>{for(const el of document.querySelectorAll('article'))el.hidden=!el.querySelector('h2').textContent.toLowerCase().includes(search.value.toLowerCase())||!!state.value&&el.dataset.status!==state.value||!!size.value&&el.dataset.size!==size.value};
for(const el of document.querySelectorAll('input[type=range]'))el.oninput=()=>el.nextElementSibling.style.setProperty('--position',el.value+'%');
</script></html>`
	);
}

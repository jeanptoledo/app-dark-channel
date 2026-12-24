/** Mostra a página de um arquivo do Wikimedia Commons (origem, licença, revisão), para conferir antes de usar. Só leitura. Uso: npx tsx scripts/commons-licenca.ts "Ziraldo (2013).jpg" ["Template:Agência Brasil" ...] */
const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch" };
for (const t of (process.argv[2] ?? "").split("|").map((x) => x.trim()).filter(Boolean)) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  const titulo = /^(Template|File|Commons|Module):/.test(t) ? t : `File:${t}`;
  u.search = new URLSearchParams({ action: "query", format: "json", prop: "revisions|categories", rvprop: "content", rvslots: "main", cllimit: "50", titles: titulo, redirects: "1" }).toString();
  const j = (await (await fetch(u, { headers: UA })).json()) as { query?: { pages?: Record<string, { revisions?: { slots: { main: { "*": string } } }[]; categories?: { title: string }[] }> } };
  const p = Object.values(j.query?.pages ?? {})[0];
  console.log(`LIC === ${titulo}`);
  for (const l of (p?.revisions?.[0]?.slots.main["*"] ?? "não encontrado").slice(0, 5000).split("\n")) console.log(`LIC ${l}`);
  console.log(`LIC categorias: ${(p?.categories ?? []).map((c) => c.title).join(" | ")}`);
}
export {};

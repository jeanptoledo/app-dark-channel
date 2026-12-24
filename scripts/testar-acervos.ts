/**
 * Testa os acervos de imagens reais para alguns termos (sem baixar nada): quantos resultados cada um dá e com que licenças.
 * Uso: npx tsx scripts/testar-acervos.ts "geoglifos Acre;Acre geoglyphs"
 */
const termos = (process.argv[2] ?? "").split(";").map((x) => x.trim()).filter(Boolean);
const UA = { "User-Agent": "DarkStudio/1.0 (github.com/jeanptoledo/app-dark-channel)" };
for (const t of termos) {
  const ov = new URL("https://api.openverse.org/v1/images/");
  ov.search = new URLSearchParams({ q: t, license_type: "commercial", page_size: "20", mature: "false" }).toString();
  const r1 = await fetch(ov, { headers: UA }).catch((e) => e as Error);
  if (r1 instanceof Error || !r1.ok) console.log(`Openverse "${t}": falhou (${r1 instanceof Error ? r1.message : r1.status})`);
  else {
    const j = (await r1.json()) as { result_count?: number; results?: { title?: string; license: string; source?: string; width?: number }[] };
    const rs = j.results ?? [];
    console.log(`Openverse "${t}": ${j.result_count ?? 0} no total; 20 primeiros: ${rs.filter((x) => (x.width ?? 0) >= 800).length} com 800px+`);
    for (const x of rs.slice(0, 8)) console.log(`  - [${x.license} | ${x.source}] ${(x.title ?? "").slice(0, 80)} (${x.width}px)`);
  }
  const cm = new URL("https://commons.wikimedia.org/w/api.php");
  cm.search = new URLSearchParams({ action: "query", format: "json", list: "search", srnamespace: "6", srlimit: "20", srsearch: `${t} filetype:bitmap` }).toString();
  const r2 = await fetch(cm, { headers: UA }).catch((e) => e as Error);
  if (r2 instanceof Error || !r2.ok) console.log(`Commons "${t}": falhou`);
  else {
    const j = (await r2.json()) as { query?: { searchinfo?: { totalhits?: number }; search?: { title: string }[] } };
    console.log(`Commons "${t}": ${j.query?.searchinfo?.totalhits ?? 0} no total`);
    for (const x of (j.query?.search ?? []).slice(0, 20)) console.log(`  - ${x.title.slice(0, 130)}`);
  }
  await new Promise((ok) => setTimeout(ok, 3500));
}
export {};

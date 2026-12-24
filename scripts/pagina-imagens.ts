/**
 * Lista as imagens, legendas e a licença de páginas de artigos (para achar figuras com licença livre). Só leitura.
 * Uso: npx tsx scripts/pagina-imagens.ts "https://... https://..."
 */
const UA = { "user-agent": "Mozilla/5.0 (compatible; DarkStudioBot/1.0; +https://github.com/jeanptoledo/app-dark-channel)" };
for (const u of (process.argv[2] ?? "").split(/\s+/).filter((x) => /^https:\/\//.test(x))) {
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(40_000) }).catch((e) => e as Error);
  if (r instanceof Error || !r.ok) {
    console.log(`PG ${u}: falhou (${r instanceof Error ? r.message : r.status})`);
    continue;
  }
  const h = await r.text();
  console.log(`PG ${r.url} | ${h.length} caracteres`);
  const lic = new Set([...h.matchAll(/creativecommons\.org\/(?:licenses|publicdomain)\/[a-z0-9./-]+/gi)].map((m) => m[0]));
  console.log(`PG licenças citadas: ${[...lic].join(" | ") || "nenhuma"}`);
  const urls = new Set([...h.matchAll(/(?:src|href|data-src|data-original-image|content|data-zoom-image|srcset)="([^"\s]+\.(?:jpe?g|png|tiff?|webp|gif|pdf|docx?)(?:\?[^"\s]*)?)/gi)].map((m) => new URL(m[1].replace(/&amp;/g, "&"), r.url).href));
  for (const x of [...urls].slice(0, 80)) console.log(`PG   ${x}`);
  for (const m of [...h.matchAll(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/gi)].slice(0, 30)) console.log(`PG   legenda: ${m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)}`);
}
export {};

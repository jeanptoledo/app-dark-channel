/** Muda o dia de Shorts já agendados no YouTube (nunca os públicos). Uso: npx tsx scripts/shorts-mover.ts "b2619885-3=2026-12-31T09:00" (hora de Brasília) */
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";
import { validarTemplate } from "../src/lib/core/template";
import { accessToken, publicar, situacao } from "../src/lib/integracoes/youtube";

const db = supabaseServico();
for (const par of (process.argv[2] ?? "").split(";").map((x) => x.trim()).filter(Boolean)) {
  const [, p, n, hora] = par.match(/^([0-9a-f]{8})-(\d)=(\d{4}-\d\d-\d\dT\d\d:\d\d)$/) ?? [];
  if (!p) throw new Error(`formato: ${par}`);
  const novo = new Date(`${hora}:00-03:00`);
  if (novo.getTime() < Date.now() + 1800e3) throw new Error(`data no passado: ${par}`);
  const { data } = await db.from("videos").select("id, metadados, canal_id, canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).single();
  const m = data!.metadados as { shorts: InfoShort[] };
  const s = m.shorts.find((x) => x.n === Number(n));
  if (!s?.youtube_id) throw new Error(`${p} Short ${n}: não está no YouTube`);
  const { data: seg } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", data!.canal_id).single();
  const acesso = await accessToken(seg!.youtube_refresh_token);
  const [antes] = await situacao(acesso, [s.youtube_id]);
  if (!antes?.status?.publishAt) throw new Error(`${p} Short ${n}: não está agendado (já público?)`);
  await publicar(acesso, s.youtube_id, novo, validarTemplate((data!.canais as unknown as { template: unknown }).template).qualidade.conteudo_sintetico);
  s.publicar_em = novo.toISOString();
  await db.from("videos").update({ metadados: m }).eq("id", data!.id);
  const [depois] = await situacao(acesso, [s.youtube_id]);
  console.log(`SH ${p} Short ${n}: ${antes.status.publishAt} -> ${depois?.status?.publishAt}`);
}

/**
 * Shorts já agendados no YouTube para o mesmo horário: mantém o primeiro e passa os outros para um horário livre do mesmo dia
 * (template shorts.horarios). Não mexe em Short público nem muda o dia. Uso: npx tsx scripts/shorts-espalhar.ts
 */
import { horarioDoShort, horariosDosShorts } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";
import { validarTemplate } from "../src/lib/core/template";
import { accessToken, publicar, situacao } from "../src/lib/integracoes/youtube";

const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, template");
for (const c of canais ?? []) {
  const t = validarTemplate(c.template);
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const { data: vs } = await db.from("videos").select("id, metadados").eq("canal_id", c.id).in("status", ["publicando", "agendado", "publicado"]);
  const lista = (vs ?? [])
    .flatMap((v) => ((v.metadados as { shorts?: InfoShort[] } | null)?.shorts ?? []).map((x) => ({ video: v.id as string, n: x.n, yt: x.youtube_id, quando: x.publicar_em })))
    .filter((x) => x.yt && x.quando && Date.parse(x.quando) > Date.now() + 3600e3) as { video: string; n: number; yt: string; quando: string }[];
  if (!lista.length) continue;
  lista.sort((a, b) => a.quando.localeCompare(b.quando) || b.n - a.n);
  const acesso = await accessToken(s.youtube_refresh_token);
  const noYt = new Map((await situacao(acesso, lista.map((x) => x.yt))).map((x) => [x.id, x.status]));
  const usados: Date[] = [];
  for (const x of lista) {
    const atual = new Date(x.quando);
    const repetido = usados.some((u) => Math.abs(u.getTime() - atual.getTime()) < 60_000);
    // Os horários dos que ainda vêm também contam, para não empurrar um Short para cima de outro.
    const ocupados = [...usados, ...lista.filter((y) => y !== x).map((y) => new Date(y.quando))];
    const novo = repetido && noYt.get(x.yt)?.publishAt ? horarioDoShort(t.agenda.fuso, atual, 0, horariosDosShorts(t), ocupados) : null;
    if (novo && novo.getTime() !== atual.getTime()) {
      await publicar(acesso, x.yt, novo, t.qualidade.conteudo_sintetico);
      const { data: v } = await db.from("videos").select("metadados").eq("id", x.video).single();
      const m = v!.metadados as { shorts: InfoShort[] };
      await db.from("videos").update({ metadados: { ...m, shorts: m.shorts.map((y) => (y.n === x.n ? { ...y, publicar_em: novo.toISOString() } : y)) } }).eq("id", x.video);
      x.quando = novo.toISOString();
      console.log(`SH ${x.video.slice(0, 8)} Short ${x.n}: ${atual.toISOString()} -> ${x.quando}`);
    } else console.log(`SH ${x.video.slice(0, 8)} Short ${x.n}: fica em ${x.quando}`);
    usados.push(new Date(x.quando));
  }
}

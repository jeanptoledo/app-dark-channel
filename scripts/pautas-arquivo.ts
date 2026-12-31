/**
 * Põe no canal um tema e pautas escolhidas a dedo (templates/pautas/<nome>.yaml) e já manda escrever os roteiros.
 * Use só com pautas que o dono do canal aprovou. Roteiro e vídeo final continuam esperando o OK dele.
 * Rodar de novo não duplica: pauta com título já existente, ou com o primeiro termo de busca no título de outra, é pulada.
 * Com "dia" (AAAA-MM-DD) o vídeo já entra na agenda; se o dia estiver ocupado, nada é criado.
 * "so_cadastrar: true": a pauta só entra na tela Pautas, com a data planejada. Nenhum roteiro ou vídeo começa até o dono tocar em Produzir.
 * "atualiza: Título antigo": reescreve essa pauta (só se ainda não virou vídeo) em vez de criar outra. "data_especial": dia (MM-DD) e motivo.
 * "sem_data" (lista de títulos): tira a data planejada de pautas que ficaram na reserva.
 * Uso: npx tsx scripts/pautas-arquivo.ts imperios-que-ruiram
 */
import fs from "node:fs";
import { parse } from "yaml";
import { supabaseServico } from "../src/lib/core/banco";
import { medirMaterial } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import { itensDaAgenda, marcarNaAgenda } from "../src/lib/agenda";
import { comDataEspecial, diaPlanejado, motivoDaPauta } from "../src/lib/core/agenda";
import { aprovarIdeia } from "../src/lib/fluxo";

type Arquivo = { canal: string; tema: string; so_cadastrar?: boolean; pautas: { titulo: string; pergunta_central: string; resumo: string; termos_de_busca: string[]; dia?: string; pontuacao?: number; motivo?: string; data_especial?: { dia: string; motivo: string }; atualiza?: string }[]; sem_data?: string[] };

const nome = process.argv[2] ?? "";
if (!/^[a-z0-9-]+$/.test(nome)) throw new Error("Informe o nome do arquivo em templates/pautas, sem .yaml");
const a = parse(fs.readFileSync(`templates/pautas/${nome}.yaml`, "utf8")) as Arquivo;

const db = supabaseServico();
const { data: canal, error } = await db.from("canais").select("id, nome, template").eq("template_slug", a.canal).single();
if (error || !canal) throw new Error(`Canal não encontrado: ${error?.message ?? a.canal}`);

const t = validarTemplate(canal.template);
if (!t.pauta.temas.includes(a.tema)) {
  t.pauta.temas.push(a.tema);
  const { error: e } = await db.from("canais").update({ template: t }).eq("id", canal.id);
  if (e) throw new Error(e.message);
  console.log("tema incluído");
} else console.log("tema já estava no canal");

for (const titulo of a.sem_data ?? []) {
  const { data: i } = await db.from("ideias").select("id, motivo").eq("canal_id", canal.id).eq("titulo", titulo).eq("status", "nova").maybeSingle();
  if (!i) { console.log(`sem_data: não achei "${titulo}" entre as novas`); continue; }
  const { error: e } = await db.from("ideias").update({ motivo: diaPlanejado(i.motivo ?? "").motivo }).eq("id", i.id);
  if (e) throw new Error(e.message);
  console.log(`na reserva, sem data: ${titulo}`);
}
for (const p of a.pautas) {
  const motivo = comDataEspecial(motivoDaPauta(p.dia && a.so_cadastrar ? p.dia : null, p.motivo ?? `Escolhida pelo dono do canal (${nome})`), p.data_especial ?? null);
  if (p.atualiza) {
    const { data: antiga } = await db.from("ideias").select("id, status").eq("canal_id", canal.id).eq("titulo", p.atualiza).in("status", ["nova", "descartada"]).maybeSingle();
    if (antiga) {
      const { error: e } = await db.from("ideias").update({ status: "nova", titulo: p.titulo, pergunta_central: p.pergunta_central, resumo: p.resumo.trim(), termos_de_busca: p.termos_de_busca, motivo, ...(p.pontuacao ? { pontuacao: p.pontuacao } : {}) }).eq("id", antiga.id);
      if (e) throw new Error(e.message);
      console.log(`atualizada (${antiga.status} -> nova, ${p.dia ?? "sem data"}): ${p.atualiza} -> ${p.titulo}`);
      continue;
    }
  }
  const { data: ja, error: e1 } = await db.from("ideias").select("id, status, titulo").eq("canal_id", canal.id).or(`titulo.eq."${p.titulo.replaceAll('"', "")}",titulo.ilike."%${p.termos_de_busca[0]}%"`).limit(1);
  if (e1) throw new Error(e1.message);
  if (ja?.length) {
    console.log(`pulada (já existe, ${ja[0].status}: ${ja[0].titulo}): ${p.titulo}`);
    continue;
  }
  if (p.dia) {
    const { fuso } = validarTemplate(canal.template).agenda;
    const ocupado = (await itensDaAgenda(canal.id, db)).find((i) => i.publicar_em && new Date(i.publicar_em).toLocaleDateString("en-CA", { timeZone: fuso }) === p.dia);
    if (ocupado) {
      console.log(`pulada (${p.dia} já tem "${ocupado.titulo}"): ${p.titulo}`);
      continue;
    }
  }
  const material = await medirMaterial(p.termos_de_busca, t.idioma.split("-")[0]).catch(() => null);
  const { data: ideia, error: e2 } = await db
    .from("ideias")
    .insert({ canal_id: canal.id, titulo: p.titulo, pergunta_central: p.pergunta_central, resumo: p.resumo.trim(), termos_de_busca: p.termos_de_busca, motivo, ...(p.pontuacao ? { pontuacao: p.pontuacao } : {}) })
    .select("id")
    .single();
  if (e2) throw new Error(e2.message);
  if (a.so_cadastrar) {
    console.log(`cadastrada, sem produzir (${p.dia ?? "sem data"}): ${p.titulo} | material ${JSON.stringify(material)}`);
    continue;
  }
  const video = await aprovarIdeia(ideia.id, db);
  if (p.dia && video) {
    const erro = await marcarNaAgenda(video, p.dia, db);
    console.log(erro ? `ERRO ao marcar ${p.dia}: ${erro}` : `na agenda: ${p.dia}`);
  }
  console.log(`roteiro na fila: ${p.titulo} | vídeo ${video?.slice(0, 8)} | material ${JSON.stringify(material)}`);
}

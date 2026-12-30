/**
 * Troca o roteiro inteiro de um vídeo pronto (ainda não enviado) pelo de templates/roteiros/<id8>.json e produz tudo de novo:
 * narração, imagens, animações, título, capas e Shorts. O vídeo fica "em conferência" até reproduzir:ID:liberar.
 * O roteiro, os metadados, a prévia e a capa de antes ficam guardados no bucket "previas" (<canal>/<id>-roteiro-antigo.*).
 * Só usar ":gravar" depois do OK do dono: gasta voz, imagens e IA.
 * Uso: npx tsx scripts/roteiro-do-arquivo.ts b2619885[:gravar]   (sem nada, só confere)
 */
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";
import { lerDesenhos } from "../src/lib/core/desenhos";
import { dirigirArte } from "../src/lib/core/etapas";
import { validarTemplate } from "../src/lib/core/template";
import { RoteiroSchema } from "../src/lib/core/tipos";
import { enfileirar } from "../src/lib/fluxo";
import { llmAnthropic } from "../src/lib/provedores/llm";

const [p = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const arquivo = JSON.parse(await fs.readFile(`templates/roteiros/${p}.json`, "utf8")) as { material: string };
const novo = RoteiroSchema.parse(arquivo);
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, publicar_em, versao_roteiro, roteiro, metadados, checagem, capa_caminho, canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
// Aprovado com o texto antigo ("publicando") também pode: o envio marcado é cancelado e o vídeo novo pede outro OK. A data fica.
const conferindo = v.status === "produzindo" && !!(v.metadados as { em_conferencia?: boolean } | null)?.em_conferencia;
if (v.youtube_video_id || !(["aguardando_ok", "publicando", "pesquisando", "aguardando_roteiro"].includes(v.status) || conferindo)) throw new Error(`status ${v.status}: só troco o roteiro de vídeo pronto e ainda não enviado`);
const enviados = ((v.metadados as { shorts?: { n: number; youtube_id?: string }[] } | null)?.shorts ?? []).filter((s) => s.youtube_id);
if (enviados.length) throw new Error(`Shorts ${enviados.map((s) => s.n).join(", ")} já estão no YouTube`);
const { data: tarefas } = await db.from("tarefas").select("tipo, status").eq("video_id", v.id).in("status", ["pendente", "rodando"]);
const fila = (tarefas ?? []).filter((f) => !(f.tipo === "publicar" && f.status === "pendente"));
if (fila.length) throw new Error(`há tarefa na fila: ${fila.map((f) => `${f.tipo} ${f.status}`).join(", ")}`);
const desenhos = await lerDesenhos(v.id);
const alem = Object.entries(desenhos?.cenas ?? {}).filter(([k, d]) => Number(k) + d.cenas - 1 > novo.cenas.length);
if (alem.length) throw new Error(`desenhos em cenas que não existem: ${alem.map(([k]) => k).join(", ")}`);
if (tarefas?.length) console.log(`ROT envio marcado do texto antigo: ${modo === "gravar" ? "será cancelado" : "cancelar ao gravar"}`);
console.log(`ROT ${v.titulo} | ${v.status} | estreia ${v.publicar_em} | hoje ${(v.roteiro as { cenas: unknown[] } | null)?.cenas.length ?? 0} cenas`);
console.log(`ROT novo: ${novo.titulo} | ${novo.cenas.length} cenas, ${novo.cenas.reduce((a, c) => a + c.narracao.split(/\s+/).length, 0)} palavras`);
console.log(`ROT desenhos: abertura ${desenhos?.abertura?.cenas ?? 0} cenas; ${Object.keys(desenhos?.cenas ?? {}).join(", ") || "nenhuma"}; falas ${Object.keys(desenhos?.falas ?? {}).join(", ") || "nenhuma"}`);
if (modo !== "gravar") {
  console.log("ROT só conferência; nada foi gravado");
  process.exit(0);
}

const template = validarTemplate((v.canais as unknown as { template: unknown }).template);
const { roteiro, custo } = await dirigirArte(template, llmAnthropic(), novo, arquivo.material);
// O ano na tela e os capítulos são os do arquivo; o diretor de arte só escolhe imagens e animações.
const balde = db.storage.from("previas"), base = `${v.canal_id}/${v.id}`;
const guardado = JSON.stringify({ titulo: v.titulo, roteiro: v.roteiro, metadados: v.metadados, checagem: v.checagem });
const g = await balde.upload(`${base}-roteiro-antigo.json`, guardado, { contentType: "application/json" });
if (g.error) throw new Error(`cópia do roteiro atual: ${g.error.message}`);
// Vídeo criado por video-da-pauta.ts ainda não tem prévia para guardar.
if (!["pesquisando", "aguardando_roteiro"].includes(v.status) && !(v.metadados as { sem_previa?: boolean } | null)?.sem_previa) {
  const c = await balde.copy(`${base}.mp4`, `${base}-roteiro-antigo.mp4`);
  if (c.error) throw new Error(`cópia da prévia atual: ${c.error.message}`);
}
if (v.capa_caminho) {
  const { data: capa } = await db.storage.from("capas").download(v.capa_caminho);
  if (capa) await balde.upload(`${base}-roteiro-antigo.jpg`, Buffer.from(await capa.arrayBuffer()), { contentType: "image/jpeg", upsert: true });
}
// Primeiro cancela o envio: o texto antigo não pode mais subir.
const { error: eEnvio } = await db.from("tarefas").delete().eq("video_id", v.id).eq("tipo", "publicar").eq("status", "pendente");
if (eEnvio) throw new Error(eEnvio.message);
const { data: ok, error } = await db.from("videos").update({
  roteiro, titulo: novo.titulo, checagem: null, versao_roteiro: (v.versao_roteiro ?? 0) + 1, status: "produzindo", erro: null, progresso: null,
  metadados: { do_zero: true, em_conferencia: true },
}).eq("id", v.id).eq("status", v.status).is("youtube_video_id", null).select("id");
if (error || !ok?.length) throw new Error(error?.message ?? "o vídeo mudou de status no meio do caminho");
await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: custo.provedor, item: custo.item, quantidade: custo.quantidade, unidade: custo.unidade, usd: custo.usd });
await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
roteiro.cenas.forEach((x, i) => console.log(`ROT [${i + 1}] ${x.animacao ? `${x.animacao.tipo} (${x.animacao.cenas_seguidas ?? 1}): ${x.animacao.titulo}` : x.busca || "IA"}`));
console.log("ROT gravado e na fila; a versão anterior ficou guardada");

/**
 * Textos públicos (título, abertura da descrição, tags e textos dos Shorts) de vídeos que ainda vão estrear. Não refaz vídeo,
 * não mexe em capa, status, agenda nem aprovação. O que já está no YouTube muda lá também (só o snippet).
 * Roda dentro do comitê de embalagem: relatorio embalagem:textos-ver | embalagem:textos:<arquivo>[:aplicar] | embalagem:textos-capa:<id8> (mostra a capa)
 * embalagem:textos-no-ar compara a abertura da descrição no YouTube com a do app.
 * Arquivo: templates/textos/<arquivo>.yaml. Sem ":aplicar" só mostra o antes e o depois. Aplicar de novo não muda nada.
 */
import fs from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import type { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";

type Snippet = { title: string; description: string; tags?: string[]; categoryId: string; defaultLanguage?: string; defaultAudioLanguage?: string };
type Yt = (u: string, init?: RequestInit) => Promise<{ items?: { id: string; snippet: Snippet; status: { privacyStatus: string } }[] }>;
type Meta = { titulo: string; descricao: string; tags: string[]; texto_capa?: string; shorts?: InfoShort[] };

const Texto = z.object({
  id: z.string().regex(/^[0-9a-f]{8}$/),
  titulo: z.string().max(100).optional(),
  abertura: z.string().max(1500).optional(),
  tags: z.array(z.string().max(60)).max(30).optional(),
  trocas: z.array(z.tuple([z.string().min(3), z.string()])).optional().describe("[de, para] no resto da descrição (nome de fonte que entrega o final); só para vídeo que ainda não subiu"),
  publicado: z.boolean().default(false).describe("libera a troca da abertura de um vídeo que já está no ar (só descrição; título, capa e tags ficam)"),
  shorts: z.record(z.string(), z.object({ titulo: z.string().max(95).optional(), descricao: z.string().max(600).optional() }).strict()).optional(),
}).strict();

/** Troca só os parágrafos de abertura: capítulos, fontes, rodapé e créditos das imagens ficam iguais. */
export function trocarAbertura(descricao: string, abertura: string) {
  const i = descricao.search(/^(Capítulos:|Fontes:|0:00 )/m);
  if (i < 0) throw new Error("descrição sem capítulos nem fontes: não sei onde a abertura termina");
  return `${abertura.trim()}\n\n${descricao.slice(i)}`;
}

const STATUS = ["aguardando_ok", "publicando", "agendado"];

export async function textosPublicos(arg: string, db: ReturnType<typeof supabaseServico>, canalId: string, yt: Yt) {
  const { data } = await db.from("videos").select("id, titulo, status, publicar_em, youtube_video_id, metadados, capa_caminho, atualizado_em").eq("canal_id", canalId).in("status", [...STATUS, "produzindo", "publicado"]).order("publicar_em", { ascending: true });
  const vs = data ?? [];
  if (arg === "textos-ver" || arg === "textos-ver-publicados") {
    for (const v of vs.filter((x) => (x.status === "publicado") === (arg !== "textos-ver"))) {
      const m = v.metadados as Meta | null;
      console.log(`TXT ${JSON.stringify({ id: v.id.slice(0, 8), status: v.status, estreia: v.publicar_em?.slice(0, 10), yt: v.youtube_video_id, titulo: m?.titulo, capa: m?.texto_capa, descricao: m?.descricao, tags: m?.tags, shorts: m?.shorts?.map(({ n, titulo, descricao, gancho, youtube_id }) => ({ n, titulo, descricao, gancho, youtube_id })) })}`);
    }
    return;
  }
  if (arg.startsWith("textos-capa:")) {
    // Mostra a capa atual (base64 no log), para conferir o texto. Só leitura.
    const v = vs.find((x) => x.id.startsWith(arg.slice(12)) && /^[0-9a-f]{8}$/.test(arg.slice(12)));
    if (!v?.capa_caminho) throw new Error("vídeo sem capa");
    const { data: blob, error } = await db.storage.from("capas").download(v.capa_caminho);
    if (!blob) throw new Error(error?.message ?? "capa não encontrada");
    console.log(`TXT capa ${v.capa_caminho} | ${(v.metadados as Meta).texto_capa} | ${v.status}`);
    for (const l of Buffer.from(await blob.arrayBuffer()).toString("base64").match(/.{1,3000}/g) ?? []) await new Promise((ok) => process.stdout.write(`B64 ${l}\n`, ok)); // espera sair: o process.exit cortaria a imagem
    return;
  }
  if (arg === "textos-no-ar") {
    // Compara a descrição que está no YouTube com a do app. Só leitura.
    for (const v of vs.filter((x) => x.youtube_video_id)) {
      const d = (await yt(`videos?part=snippet&id=${v.youtube_video_id}`)).items?.[0]?.snippet.description ?? "";
      const app = (v.metadados as Meta).descricao;
      const abertura = (x: string) => x.slice(0, Math.max(0, x.search(/^(Capítulos:|Fontes:|0:00 )/m))).trim();
      console.log(`TXT ${v.id.slice(0, 8)} ${v.youtube_video_id} ${abertura(d) === abertura(app) ? "igual ao app" : "DIFERENTE"} | ${d.slice(0, 80).replace(/\n/g, " / ")}`);
    }
    return;
  }
  const [, nome = "", modo] = arg.split(":");
  if (!/^[a-z0-9-]+$/.test(nome)) throw new Error("Informe o nome do arquivo em templates/textos, sem .yaml");
  const aplicar = modo === "aplicar";
  for (const novo of z.array(Texto).parse(parse(await fs.readFile(`templates/textos/${nome}.yaml`, "utf8")))) {
    const v = vs.find((x) => x.id.startsWith(novo.id));
    const noAr = novo.publicado && !!v && (v.status === "publicado" || v.status === "agendado");
    if (novo.publicado && (novo.titulo || novo.tags || novo.shorts || novo.trocas)) throw new Error(`${novo.id}: em vídeo publicado só a abertura muda`);
    if (!v || (!STATUS.includes(v.status) && !noAr)) { console.log(`TXT ${novo.id} pulado (${v?.status ?? "não achei"})`); continue; }
    const { data: rodando } = await db.from("tarefas").select("id").eq("video_id", v.id).eq("status", "rodando").limit(1);
    if (rodando?.length) { console.log(`TXT ${novo.id} pulado: tem tarefa rodando`); continue; }
    const m = v.metadados as Meta;
    const shorts = m.shorts?.map((s) => ({ ...s, ...novo.shorts?.[String(s.n)] }));
    if (novo.trocas && v.youtube_video_id) throw new Error(`${novo.id}: trocas só valem antes do envio`);
    const depois = { ...m, titulo: novo.titulo ?? m.titulo, descricao: (novo.trocas ?? []).reduce((d, [de, para]) => d.replaceAll(de, para), novo.abertura ? trocarAbertura(m.descricao, novo.abertura) : m.descricao), tags: novo.tags ?? m.tags, ...(shorts ? { shorts } : {}) };
    // O YouTube conta bytes, e acento vale 2.
    const bytes = Buffer.byteLength(depois.descricao, "utf8");
    if (bytes > 5000) throw new Error(`${novo.id}: descrição longa demais (${bytes} bytes)`);
    console.log(`TXT ${novo.id} [${v.status}] "${m.titulo}" -> "${depois.titulo}" | capa: ${m.texto_capa} | descrição ${m.descricao.length} -> ${depois.descricao.length} | tags ${m.tags.length} -> ${depois.tags.length} | Shorts: ${Object.keys(novo.shorts ?? {}).join(", ") || "-"}`);
    if (!aplicar) continue;
    // YouTube primeiro: se falhar, o app continua mostrando o que está no ar.
    const mudar = async (id: string, f: (s: Snippet) => Partial<Snippet>, publico = false) => {
      const item = (await yt(`videos?part=snippet,status&id=${id}`)).items?.[0];
      if (!item || (item.status.privacyStatus !== "private" && !publico)) { console.log(`TXT   ${id} não mexido (${item?.status.privacyStatus ?? "não achei"})`); return; }
      const { title, description, tags, categoryId, defaultLanguage, defaultAudioLanguage } = item.snippet;
      await yt("videos?part=snippet", { method: "PUT", body: JSON.stringify({ id, snippet: { title, description, tags, categoryId, defaultLanguage, defaultAudioLanguage, ...f(item.snippet) } }) });
      const s = (await yt(`videos?part=snippet&id=${id}`)).items?.[0]?.snippet;
      console.log(`TXT   YouTube ${id}: "${title}" -> "${s?.title}" | ${s?.description.slice(0, 90).replace(/\n/g, " / ")}`);
    };
    if (v.youtube_video_id) await mudar(v.youtube_video_id, (x) => ({ ...(novo.titulo ? { title: novo.titulo } : {}), ...(novo.abertura ? { description: trocarAbertura(x.description, novo.abertura) } : {}), ...(novo.tags ? { tags: novo.tags } : {}) }), noAr);
    for (const s of shorts ?? []) {
      const antes = m.shorts?.find((x) => x.n === s.n);
      if (!s.youtube_id || !novo.shorts?.[String(s.n)] || !antes) continue;
      await mudar(s.youtube_id, (x) => ({ title: s.titulo, description: x.description.replace(antes.descricao, s.descricao) }));
    }
    const { data: ok, error } = await db.from("videos").update({ metadados: novo.abertura ? { ...depois, descricao_anterior: m.descricao } : depois }).eq("id", v.id).eq("status", v.status).eq("atualizado_em", v.atualizado_em).select("id, status, publicar_em");
    if (error || !ok?.length) throw new Error(`${novo.id}: ${error?.message ?? "o vídeo mudou no meio; rode de novo"}`);
    console.log(`TXT   app: ${ok[0].status}, estreia ${ok[0].publicar_em}`);
  }
}

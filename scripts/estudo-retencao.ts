/**
 * Estudo de gancho, recompensa e animação. Só leitura.
 *   comite-estudo:roteiros[:ID,ID]  abertura, final e quantidade de animação dos próximos vídeos
 *   comite-estudo:completos:ID,ID   o mesmo, com o roteiro inteiro
 *   comite-estudo:canais:@a,@b      mais vistos e menos vistos de cada canal (YouTube Data API) e 3 quadros de cada vídeo
 *                                   (os quadros públicos que o próprio YouTube gera), em base64 no log
 *   comite-estudo:retencao:ID,ID    curva de retenção dos nossos vídeos (YouTube Analytics)
 *   comite-estudo:descricoes:ID,ID  descrição pública de vídeos do YouTube (capítulos e ferramentas citadas)
 *   comite-estudo:embalagem:ID,ID   título, descrição, tags, fontes e todas as opções de capa guardadas (base64 no log)
 *   comite-estudo:buscas:termo,termo  o que o YouTube completa para o termo e os vídeos que aparecem na busca
 *   comite-estudo:estimativa:ARQUIVO  vídeos parecidos de cada pauta e o tamanho dos canais (templates/pautas/ARQUIVO.json)
 *   comite-estudo:comentarios:IDYT,IDYT  comentários mais relevantes de cada vídeo do YouTube, sem autor
 *   comite-estudo:outliers:ARQUIVO  vídeos longos de canais parecidos e as capas dos que mais e menos renderam
 *   comite-estudo:noar:IDYT,IDYT    capa que está no ar no YouTube (base64 no log)
 *   comite-estudo:commons:busca,busca  imagens do Wikimedia Commons com licença, autor e tamanho; as 3 primeiras saem em base64 (video=busca procura filmagens)
 *   comite-estudo:filme:Nome.webm  folha de quadros de um filme do Wikimedia Commons
 *   comite-estudo:capitulos:@a,@b   primeiros capítulos marcados na descrição de cada vídeo longo, com as views
 * Uso: npx tsx scripts/estudo-retencao.ts roteiros
 */
import { execFileSync } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { supabaseServico } from "../src/lib/core/banco";
import type { Checagem, Roteiro } from "../src/lib/core/tipos";
import { accessToken } from "../src/lib/integracoes/youtube";

const [modo = "", lista = ""] = (process.argv[2] ?? "").trim().split(":");
const db = supabaseServico();
const itens = lista.split(",").map((x) => x.trim()).filter(Boolean);
const imprimir = (x: string) => new Promise((ok) => process.stdout.write(`${x}\n`, ok));

if (modo === "roteiros" || modo === "completos") {
  const completo = modo === "completos";
  const { data } = await db.from("videos").select("id, titulo, status, publicar_em, roteiro, checagem, metadados").not("roteiro", "is", null).order("publicar_em", { ascending: true });
  const hoje = new Date().toISOString();
  for (const v of data ?? []) {
    if (itens.length ? !itens.some((p) => v.id.startsWith(p)) : !v.publicar_em || v.publicar_em < hoje) continue;
    const r = v.roteiro as Roteiro;
    const palavras = r.cenas.map((c) => c.narracao.split(/\s+/).length);
    const total = palavras.reduce((a, b) => a + b, 0);
    const animadas = r.cenas.flatMap((c, i) => (c.animacao && c.animacao.tipo !== "ficha" ? [{ i, tipo: c.animacao.tipo }] : []));
    const opus = Object.keys((v.metadados as { animacoes_sob_medida?: Record<string, unknown> } | null)?.animacoes_sob_medida ?? {}).map((x) => Number(x) + 1);
    const seg = (i: number) => Math.round((palavras.slice(0, i).reduce((a, b) => a + b, 0) / 155) * 60);
    const comite = (v.checagem as Checagem | null)?.comite;
    const ultimo = comite?.ciclos.filter((c) => !(c as { recusada?: boolean }).recusada).at(-1);
    const ret = ultimo?.membros.find((m) => /reten/i.test(m.membro));
    await imprimir(`\nEST === ${v.id.slice(0, 8)} ${String(v.publicar_em).slice(0, 10)} ${v.status} | ${v.titulo} | ${r.cenas.length} cenas, ${total} palavras`);
    await imprimir(`EST animações: ${animadas.map((a) => `[${a.i + 1}@${seg(a.i)}s ${a.tipo}]`).join(" ")} | Opus: ${opus.join(",") || "-"}`);
    await imprimir(`EST comitê: geral ${ultimo?.nota ?? "-"} | retenção ${ret?.nota ?? "-"} | ${(ret?.melhorias ?? []).slice(0, 4).join(" || ").slice(0, 900)}`);
    for (const [i, c] of r.cenas.entries()) if (completo || i < 6 || i >= r.cenas.length - 5) await imprimir(`EST [${i + 1}@${seg(i)}s${c.capitulo ? ` ${c.capitulo}` : ""}${completo && c.animacao ? ` | ${c.animacao.tipo} x${c.animacao.cenas_seguidas ?? 1}: ${c.animacao.titulo}` : ""}] ${c.narracao}`);
  }
} else if (modo === "embalagem") {
  const { data } = await db.from("videos").select("id, canal_id, titulo, metadados, capa_caminho");
  for (const v of (data ?? []).filter((x) => itens.some((p) => x.id.startsWith(p)))) {
    await imprimir(`EST ${v.id.slice(0, 8)} ${v.titulo} | capa em uso: ${v.capa_caminho}`);
    await imprimir(`META ${JSON.stringify(v.metadados)}`);
    for (const f of [`${v.id}.jpg`, `${v.id}-2.jpg`, `${v.id}-3.jpg`, `${v.id}-4.jpg`]) {
      const { data: blob } = await db.storage.from("capas").download(`${v.canal_id}/${f}`);
      if (!blob) continue;
      for (const l of Buffer.from(await blob.arrayBuffer()).toString("base64").match(/.{1,3000}/g) ?? []) await imprimir(`IMG ${f} ${l}`);
    }
  }
} else if (modo === "estimativa") {
  // Vídeos parecidos de cada pauta e o tamanho normal do canal que os publicou, para estimar views. Usa ~31 das 100 buscas do dia e ~2 mil unidades da cota geral.
  const { temas, canais } = JSON.parse(await fs.readFile(`templates/pautas/${lista}.json`, "utf8")) as { temas: Record<string, string[]>; canais: string[] };
  const { data: segredos } = await db.from("canais_segredos").select("youtube_refresh_token").not("youtube_refresh_token", "is", null).limit(1);
  const authorization = `Bearer ${await accessToken(segredos?.[0]?.youtube_refresh_token as string)}`;
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const get = async (u: string): Promise<any> => {
    const j = await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization } }).then((r) => r.json());
    if (j.error) await imprimir(`ERRO ${u.slice(0, 60)}: ${j.error.message}`.slice(0, 250));
    return j;
  };
  const emGrupos = async <T, R>(xs: T[], n: number, f: (x: T) => Promise<R>) => {
    const saida: R[] = [];
    for (let i = 0; i < xs.length; i += n) saida.push(...(await Promise.all(xs.slice(i, i + n).map(f))));
    return saida;
  };
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const resumo = (x: any) => ({ id: x.id, canal: x.snippet.channelId, nome: x.snippet.channelTitle, data: x.snippet.publishedAt.slice(0, 10), dur: x.contentDetails.duration, views: Number(x.statistics.viewCount ?? 0), titulo: x.snippet.title });
  const detalhes = async (ids: string[]) => (await emGrupos(Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50)), 5, (g) => get(`videos?part=snippet,statistics,contentDetails&id=${g.join(",")}`))).flatMap((j) => (j.items ?? []).map(resumo));
  const vistos = new Set<string>();
  await emGrupos(Object.entries(temas).flatMap(([tema, ts]) => ts.map((t) => [tema, t] as const)), 5, async ([tema, termo]) => {
    const b = await get(`search?part=id&type=video&regionCode=BR&relevanceLanguage=pt&maxResults=30&q=${encodeURIComponent(termo)}`);
    for (const v of await detalhes((b.items ?? []).map((x: { id: { videoId: string } }) => x.id.videoId))) {
      vistos.add(v.canal);
      await imprimir(`TEMA ${JSON.stringify({ tema, ...v })}`);
    }
  });
  await emGrupos([...canais, ...vistos], 8, async (c) => {
    const ch = (await get(`channels?part=statistics,contentDetails,snippet&${c.startsWith("UC") ? `id=${c}` : `forHandle=${encodeURIComponent(c)}`}`)).items?.[0];
    if (!ch) return;
    const alvo = canais.includes(c);
    const ids: string[] = [];
    let pagina = "";
    do {
      const p = await get(`playlistItems?part=contentDetails&playlistId=${ch.contentDetails.relatedPlaylists.uploads}&maxResults=50${pagina ? `&pageToken=${pagina}` : ""}`);
      ids.push(...(p.items ?? []).map((x: { contentDetails: { videoId: string } }) => x.contentDetails.videoId));
      pagina = p.nextPageToken ?? "";
    } while (pagina && ids.length < (alvo ? 300 : 50));
    const videos = (await detalhes(ids)).map((v) => [v.data, v.dur, v.views, alvo ? v.titulo : ""]);
    await imprimir(`CANAL ${JSON.stringify({ id: ch.id, nome: ch.snippet.title, inscritos: Number(ch.statistics.subscriberCount ?? 0), alvo, videos })}`);
  });
} else if (modo === "comentarios") {
  // Comentários mais relevantes de cada vídeo, sem o nome de quem escreveu. 1 unidade da cota por vídeo.
  // O acesso do canal não cobre comentários; para vídeo público basta uma chave de API.
  const chave = process.env.YOUTUBE_API_KEY;
  if (!chave) throw new Error("Falta YOUTUBE_API_KEY (segredo do GitHub).");
  for (let i = 0; i < itens.length; i += 8) await Promise.all(itens.slice(i, i + 8).map(async (id) => {
    const j = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&order=relevance&textFormat=plainText&maxResults=100&videoId=${id}`, { headers: { "x-goog-api-key": chave } }).then((r) => r.json());
    if (j.error) { await imprimir(`ERRO ${id}: ${j.error.message}`.slice(0, 250)); return; }
    for (const x of j.items ?? []) {
      const c = x.snippet.topLevelComment.snippet;
      await imprimir(`COM ${id} ${c.likeCount} ${x.snippet.totalReplyCount} ${JSON.stringify(String(c.textDisplay).slice(0, 700))}`);
    }
  }));
} else if (modo === "outliers") {
  // Vídeos longos de canais parecidos, com título e views, e as capas dos que mais e menos passaram do normal do canal.
  const canais = JSON.parse(await fs.readFile(`templates/pautas/${lista}.json`, "utf8")) as string[];
  const { data: segredos } = await db.from("canais_segredos").select("youtube_refresh_token").not("youtube_refresh_token", "is", null).limit(1);
  const authorization = `Bearer ${await accessToken(segredos?.[0]?.youtube_refresh_token as string)}`;
  const get = (u: string) => fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization } }).then((r) => r.json());
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "outliers-"));
  await Promise.all(canais.map(async (c, k) => {
    const ch = (await get(`channels?part=statistics,contentDetails,snippet&${c.startsWith("UC") ? `id=${c}` : `forHandle=${encodeURIComponent(c)}`}`)).items?.[0];
    if (!ch) { await imprimir(`EST ${c}: não encontrado`); return; }
    const ids: string[] = [];
    let pagina = "";
    do {
      const p = await get(`playlistItems?part=contentDetails&playlistId=${ch.contentDetails.relatedPlaylists.uploads}&maxResults=50${pagina ? `&pageToken=${pagina}` : ""}`);
      ids.push(...(p.items ?? []).map((x: { contentDetails: { videoId: string } }) => x.contentDetails.videoId));
      pagina = p.nextPageToken ?? "";
    } while (pagina && ids.length < 400);
    const videos: { id: string; t: string; em: string; dur: string; v: number; l: number; c: number }[] = [];
    for (let i = 0; i < ids.length; i += 50) for (const x of (await get(`videos?part=statistics,contentDetails,snippet&id=${ids.slice(i, i + 50).join(",")}`)).items ?? [])
      videos.push({ id: x.id, t: x.snippet.title, em: x.snippet.publishedAt, dur: x.contentDetails.duration ?? "PT0S", v: Number(x.statistics.viewCount ?? 0), l: Number(x.statistics.likeCount ?? 0), c: Number(x.statistics.commentCount ?? 0) });
    await imprimir(`CANAL ${JSON.stringify({ nome: ch.snippet.title, inscritos: Number(ch.statistics.subscriberCount ?? 0), videos })}`);
    const limite = new Date(Date.now() - 14 * 864e5).toISOString();
    const longos = videos.filter((x) => /H|(?:^PT|T)([4-9]|\d\d)M/.test(x.dur) && x.em < limite).sort((a, b) => b.v - a.v);
    if (longos.length < 10) return;
    for (const [n, x] of [...longos.slice(0, 4), ...longos.slice(-4)].entries()) {
      const r = await fetch(`https://i.ytimg.com/vi/${x.id}/mqdefault.jpg`);
      if (r.ok) await fs.writeFile(path.join(dir, `c${String(k).padStart(2, "0")}-${n}.jpg`), Buffer.from(await r.arrayBuffer()));
    }
    await imprimir(`LINHA c${String(k).padStart(2, "0")} ${ch.snippet.title}`);
  }));
  const fotos = (await fs.readdir(dir)).sort();
  for (let f = 0; f < fotos.length; f += 40) {
    const lote = fotos.slice(f, f + 40);
    for (const [i, x] of lote.entries()) await fs.copyFile(path.join(dir, x), path.join(dir, `l${f}-${String(i).padStart(2, "0")}.jpg`));
    const folha = path.join(dir, `folha${f}.jpg`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(dir, `l${f}-%02d.jpg`), "-vf", "scale=240:135,tile=8x5", "-frames:v", "1", "-q:v", "4", folha]);
    await imprimir(`LOTE ${f} ${lote.join(" ")}`);
    for (const l of (await fs.readFile(folha)).toString("base64").match(/.{1,3000}/g) ?? []) await imprimir(`B64-${f} ${l}`);
  }
} else if (modo === "buscas") {
  const { data: segredos } = await db.from("canais_segredos").select("youtube_refresh_token").not("youtube_refresh_token", "is", null).limit(1);
  const authorization = `Bearer ${await accessToken(segredos?.[0]?.youtube_refresh_token as string)}`;
  for (const termo of itens) {
    const s = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=pt-BR&gl=BR&ie=utf-8&oe=utf-8&q=${encodeURIComponent(termo)}`).then((r) => r.json() as Promise<[string, string[]]>).catch((e) => [termo, [`falhou: ${e}`]] as const);
    await imprimir(`EST SUGESTÕES ${termo}: ${s[1].join(" | ") || "nenhuma"}`);
    const b = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&regionCode=BR&relevanceLanguage=pt&maxResults=12&q=${encodeURIComponent(termo)}`, { headers: { authorization } }).then((r) => r.json());
    const ids = (b.items ?? []).map((x: { id: { videoId: string } }) => x.id.videoId).join(",");
    if (!ids) { await imprimir(`EST busca sem resultado: ${b.error?.message ?? "-"}`.slice(0, 200)); continue; }
    const d = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${ids}`, { headers: { authorization } }).then((r) => r.json());
    for (const x of d.items ?? []) await imprimir(`EST   ${x.statistics.viewCount} views | ${x.snippet.title} | ${x.snippet.channelTitle} | ${x.snippet.publishedAt.slice(0, 10)}`);
  }
} else if (modo === "noar" || modo === "commons") {
  const mostrar = async (nome: string, url: string) => {
    let r = await fetch(url, { headers: { "user-agent": "estudo-capas/1.0" } });
    if (r.status === 429) {
      await new Promise((ok) => setTimeout(ok, 5000));
      r = await fetch(url, { headers: { "user-agent": "estudo-capas/1.0" } });
    }
    if (!r.ok) { await imprimir(`EST ${nome}: ${r.status}`); return; }
    for (const l of Buffer.from(await r.arrayBuffer()).toString("base64").match(/.{1,3000}/g) ?? []) await imprimir(`IMG ${nome} ${l}`);
  };
  for (const [k, item] of itens.entries()) {
    if (modo === "noar") { await mostrar(`noar-${item}.jpg`, `https://i.ytimg.com/vi/${item}/maxresdefault.jpg`); continue; }
    // "cat=Nome" lista uma categoria e "arq=Nome.jpg" pega um arquivo, sem passar pela busca (que às vezes recusa).
    const origem = item.startsWith("cat=")
      ? `generator=categorymembers&gcmtype=file&gcmlimit=40&gcmtitle=${encodeURIComponent(`Category:${item.slice(4)}`)}`
      : item.startsWith("arq=")
        ? `titles=${encodeURIComponent(`File:${item.slice(4).replaceAll("%2C", ",")}`)}`
        : `generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(item.startsWith("video=") ? `${item.slice(6)} filetype:video` : `${item} filetype:bitmap`)}`;
    const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&${origem}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1600`;
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    let j: any = {};
    for (let t = 0; t < 8; t++) {
      const r = await fetch(u, { headers: { "user-agent": "estudo-capas/1.0" } });
      j = r.ok ? await r.json() : { error: { info: `HTTP ${r.status}` } };
      if (!j.error) break;
      await new Promise((ok) => setTimeout(ok, 4000));
    }
    if (!j.query) await imprimir(`EST busca ${k + 1} "${item}": ${j.error?.info ?? "nada encontrado"}`);
    type Pagina = { index: number; title: string; imageinfo: { thumburl: string; width: number; height: number; extmetadata: Record<string, { value: string }> }[] };
    const paginas = (Object.values(j.query?.pages ?? {}) as Pagina[]).filter((x) => x.imageinfo).sort((a, b) => a.index - b.index);
    for (const [i, x] of paginas.entries()) {
      const f = x.imageinfo[0];
      const limpo = (c: string) => (f.extmetadata[c]?.value ?? "-").replace(/<[^>]+>/g, "").trim().slice(0, 90);
      await imprimir(`EST busca ${k + 1}.${i + 1} ${x.title} | ${f.width}x${f.height} | ${limpo("LicenseShortName")} | ${limpo("Artist")} | ${limpo("DateTimeOriginal")} | ${limpo("ImageDescription")}`);
      if (i < 3 && /\.(jpe?g|png|tiff?)$/i.test(x.title)) await mostrar(`c${k + 1}-${i + 1}.jpg`, f.thumburl);
    }
  }
} else if (modo === "filme") {
  // Folha de quadros de um filme do Wikimedia Commons, para escolher o ponto de início de cada trecho.
  const { createHash } = await import("node:crypto");
  for (const [k, item] of itens.entries()) {
    const nome = item.replaceAll("%2C", ",").replaceAll(" ", "_");
    const h = createHash("md5").update(nome).digest("hex");
    const r = await fetch(`https://upload.wikimedia.org/wikipedia/commons/${h[0]}/${h.slice(0, 2)}/${encodeURIComponent(nome)}`, { headers: { "user-agent": "estudo-capas/1.0" } });
    if (!r.ok) { await imprimir(`EST filme ${k + 1}: HTTP ${r.status}`); continue; }
    const arq = `/tmp/filme${k + 1}.webm`;
    fsSync.writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
    const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", arq]).toString().trim());
    const passo = Math.max(4, Math.ceil(dur / 96));
    await imprimir(`EST filme ${k + 1} "${nome}": ${dur.toFixed(1)} s, um quadro a cada ${passo} s, 8 por linha, 6 linhas por folha`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", arq, "-vf", `fps=1/${passo}:start_time=0,scale=240:-2,tile=8x6`, "-q:v", "5", `/tmp/folha${k + 1}-%d.jpg`]);
    for (let f = 1; fsSync.existsSync(`/tmp/folha${k + 1}-${f}.jpg`); f++)
      for (const l of fsSync.readFileSync(`/tmp/folha${k + 1}-${f}.jpg`).toString("base64").match(/.{1,3000}/g) ?? []) await imprimir(`IMG f${k + 1}-${f}.jpg ${l}`);
  }
} else if (modo === "capitulos") {
  const { data: segredos } = await db.from("canais_segredos").select("youtube_refresh_token").not("youtube_refresh_token", "is", null).limit(1);
  const authorization = `Bearer ${await accessToken(segredos?.[0]?.youtube_refresh_token as string)}`;
  const get = (u: string) => fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization } }).then((r) => r.json());
  for (const canal of itens) {
    const ch = (await get(`channels?part=contentDetails,snippet&${canal.startsWith("UC") ? `id=${canal}` : `forHandle=${encodeURIComponent(canal)}`}`)).items?.[0];
    if (!ch) { await imprimir(`EST ${canal}: não encontrado`); continue; }
    const ids: string[] = [];
    let pagina = "";
    do {
      const p = await get(`playlistItems?part=contentDetails&playlistId=${ch.contentDetails.relatedPlaylists.uploads}&maxResults=50${pagina ? `&pageToken=${pagina}` : ""}`);
      ids.push(...(p.items ?? []).map((x: { contentDetails: { videoId: string } }) => x.contentDetails.videoId));
      pagina = p.nextPageToken ?? "";
    } while (pagina && ids.length < 300);
    await imprimir(`EST === ${ch.snippet.title} | ${ids.length} vídeos lidos`);
    for (let i = 0; i < ids.length; i += 50) for (const x of (await get(`videos?part=statistics,contentDetails,snippet&id=${ids.slice(i, i + 50).join(",")}`)).items ?? []) {
      const caps = [...String(x.snippet.description).matchAll(/(?:^|\s)((?:\d+:)?\d{1,2}:\d{2})\s*[-–—|:]?\s*([^\n]{0,45})/g)].slice(0, 3).map((m) => `${m[1]} ${m[2].trim()}`);
      if (caps[0]?.match(/^0?0:00/) && caps.length === 3) await imprimir(`CAP ${x.id} ${x.statistics.viewCount} ${x.contentDetails.duration} | ${x.snippet.title.slice(0, 70)} | ${caps.join(" / ")}`);
    }
  }
} else if (modo === "canais") {
  const { data: segredos } = await db.from("canais_segredos").select("youtube_refresh_token").not("youtube_refresh_token", "is", null).limit(1);
  const acesso = await accessToken(segredos?.[0]?.youtube_refresh_token as string);
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const get = async (u: string): Promise<any> => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization: `Bearer ${acesso}` } });
    const j = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${j.error?.message ?? ""}`.slice(0, 200));
    return j;
  };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "estudo-"));
  for (const [k, canal] of itens.entries()) {
    try {
      const ch = (await get(`channels?part=statistics,contentDetails,snippet&${canal.startsWith("UC") ? `id=${canal}` : `forHandle=${encodeURIComponent(canal)}`}`)).items?.[0];
      if (!ch) { await imprimir(`EST ${canal}: não encontrado`); continue; }
      const ids: string[] = [];
      let pagina = "";
      do {
        const p = await get(`playlistItems?part=contentDetails&playlistId=${ch.contentDetails.relatedPlaylists.uploads}&maxResults=50${pagina ? `&pageToken=${pagina}` : ""}`);
        ids.push(...p.items.map((x: { contentDetails: { videoId: string } }) => x.contentDetails.videoId));
        pagina = p.nextPageToken ?? "";
      } while (pagina && ids.length < 300);
      const vs: { id: string; titulo: string; data: string; seg: number; views: number; likes: number; com: number }[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        for (const x of (await get(`videos?part=statistics,contentDetails,snippet&id=${ids.slice(i, i + 50).join(",")}`)).items) {
          const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(x.contentDetails.duration) ?? [];
          vs.push({ id: x.id, titulo: x.snippet.title, data: x.snippet.publishedAt.slice(0, 10), seg: Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0), views: Number(x.statistics.viewCount ?? 0), likes: Number(x.statistics.likeCount ?? 0), com: Number(x.statistics.commentCount ?? 0) });
        }
      }
      // Vídeos longos com 14 dias ou mais no ar, para comparar views de igual para igual.
      const limite = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
      const longos = vs.filter((v) => v.seg > 180 && v.data <= limite).sort((a, b) => b.views - a.views);
      const med = longos[Math.floor(longos.length / 2)]?.views ?? 0;
      await imprimir(`\nEST === ${k + 1} ${ch.snippet.title} | ${ch.statistics.subscriberCount} inscritos | ${vs.length} vídeos lidos, ${longos.length} longos | mediana ${med}`);
      const escolhidos = longos.length > 12 ? [...longos.slice(0, 6), ...longos.slice(-6)] : longos;
      const quadros: string[] = [];
      for (const [n, v] of escolhidos.entries()) {
        await imprimir(`EST ${k + 1}.${n + 1} ${v.id} ${v.data} ${Math.floor(v.seg / 60)}min${v.seg % 60} views ${v.views} likes ${v.likes} com ${v.com} | ${v.titulo}`);
        for (const q of [1, 2, 3]) {
          const f = path.join(dir, `${k}-${String(quadros.length).padStart(3, "0")}.jpg`);
          const r = await fetch(`https://i.ytimg.com/vi/${v.id}/hq${q}.jpg`);
          if (r.ok) await fs.writeFile(f, Buffer.from(await r.arrayBuffer()));
          else execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=gray:s=480x360", "-frames:v", "1", f]);
          quadros.push(f);
        }
      }
      if (!quadros.length) continue;
      const folha = path.join(dir, `folha-${k}.jpg`);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(dir, `${k}-%03d.jpg`), "-vf", `crop=iw:ih*0.75,scale=320:180,tile=6x${Math.ceil(quadros.length / 6)}`, "-frames:v", "1", "-q:v", "5", folha]);
      for (const l of (await fs.readFile(folha)).toString("base64").match(/.{1,3000}/g) ?? []) await imprimir(`B64-${k + 1} ${l}`);
    } catch (e) {
      await imprimir(`EST ${canal}: erro ${e instanceof Error ? e.message : e}`);
    }
  }
} else if (modo === "retencao" || modo === "descricoes") {
  const { data: segredos } = await db.from("canais_segredos").select("youtube_refresh_token").not("youtube_refresh_token", "is", null).limit(1);
  const headers = { authorization: `Bearer ${await accessToken(segredos?.[0]?.youtube_refresh_token as string)}` };
  const fim = new Date().toISOString().slice(0, 10);
  if (modo === "descricoes") {
    const j = await (await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${itens.join(",")}`, { headers })).json();
    for (const x of j.items ?? []) await imprimir(`EST ${x.id} ${x.snippet.title} | sintético: ${x.status?.containsSyntheticMedia ?? "-"}\nEST   ${x.snippet.description.replace(/\n+/g, " / ").slice(0, 1500)}`);
  } else {
    for (const id of itens) {
      const u = `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=2026-12-01&endDate=${fim}&dimensions=elapsedVideoTimeRatio&metrics=audienceWatchRatio&filters=video==${id}`;
      const j = await (await fetch(u, { headers })).json();
      await imprimir(`EST ${id} ${j.error?.message ?? (j.rows ?? []).map((r: number[]) => `${Math.round(r[0] * 100)}:${r[1].toFixed(2)}`).join(" ")}`);
    }
  }
} else throw new Error("use roteiros, canais, retencao ou descricoes");

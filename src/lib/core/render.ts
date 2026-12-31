import fs from "node:fs/promises";
import path from "node:path";
import { executar } from "./processo";

/** Duração de um arquivo de mídia, em segundos. */
export async function duracao(arquivo: string) {
  const s = await executar("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", arquivo]);
  const d = Number.parseFloat(s.trim());
  if (!Number.isFinite(d)) throw new Error(`Não consegui medir a duração de ${arquivo}`);
  return d;
}

let fonteCache: string | undefined;
/** Arquivo de fonte para capa e legendas: FONTE_ARQUIVO, ou a que o sistema tiver (DejaVu Sans Bold). */
export async function arquivoFonte() {
  if (fonteCache) return fonteCache;
  if (process.env.FONTE_ARQUIVO) return (fonteCache = process.env.FONTE_ARQUIVO);
  const f = (await executar("fc-match", ["-f", "%{file}", "DejaVu Sans:bold"]).catch(() => "")).trim();
  if (!f) throw new Error("Nenhuma fonte encontrada. Instale fonts-dejavu ou defina FONTE_ARQUIVO.");
  return (fonteCache = f);
}

export const FPS = 30;

/**
 * Tratamento de cor comum a todas as imagens do vídeo (IA e acervo): mesma saturação, temperatura, vinheta e grão.
 * Aproxima fotos reais, gravuras e pinturas de IA, para o vídeo não parecer uma colagem de estilos.
 */
export function filtroAcabamento(tom: "quente" | "frio" | "neutro" = "quente") {
  const cor =
    tom === "quente" ? "colorbalance=rs=0.06:gs=0.02:bs=-0.07:rm=0.04:gm=0.01:bm=-0.05:rh=0.03:bh=-0.03"
    : tom === "frio" ? "colorbalance=rs=-0.04:gs=0.0:bs=0.06:rm=-0.03:bm=0.04"
    : "colorbalance=rs=0.02:bs=-0.02";
  return `eq=saturation=0.78:contrast=1.05:gamma=0.97,${cor},vignette=angle=PI/5,noise=alls=5:allf=t`;
}

/**
 * Uma cena: imagem parada com zoom lento (efeito "Ken Burns"), na duração exata da narração.
 * Cenas pares aproximam, ímpares afastam, para não ficar repetitivo.
 */
export type Letreiro = { topo?: string; titulo: string; ate?: number; pequeno?: boolean };

/** Texto sobre a cena (título de capítulo ou lista da introdução), com fundo escurecido e fade. */
async function filtroLetreiro(l: Letreiro, destino: string, largura: number, altura: number) {
  const fonte = await arquivoFonte();
  const ate = l.ate ?? 3.6;
  const alfa = `if(lt(t,0.5),t/0.5,if(lt(t,${ate - 0.6}),1,if(lt(t,${ate}),(${ate}-t)/0.6,0)))`;
  const partes = [`drawbox=x=0:y=0:w=iw:h=ih:color=black@0.55:t=fill:enable='lt(t,${ate})'`];
  const tam = Math.round(altura * (l.pequeno ? 0.045 : 0.085));
  // Uma drawtext por linha: com quebras de linha no arquivo, o FFmpeg 6.1 (com shaping) desenha um quadrado no fim de cada linha.
  let linhas = l.titulo.split(/\r?\n/).map((x) => x.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, "").trim()).filter(Boolean);
  // Título de uma linha só (abertura, capítulo): quebra em linhas centralizadas para caber em 85% da largura.
  const centralizar = linhas.length === 1;
  if (centralizar) linhas = quebrarEmLinhas(linhas[0], Math.max(8, Math.floor((largura * 0.85) / (tam * 0.68))));
  const altLinha = Math.round(tam * 1.5);
  const blocoAlt = linhas.length * altLinha;
  if (l.topo) {
    const topoTxt = `${destino}.topo.txt`;
    await fs.writeFile(topoTxt, l.topo.replace(/[\r\n]+/g, " ").trim());
    partes.push(
      `drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(topoTxt)}':fontsize=${Math.round(altura * 0.04)}:fontcolor=0xD4AF37:alpha='${alfa}':x=(w-text_w)/2:y=h*0.36`,
    );
  }
  // Lista (várias linhas): alinhada à esquerda num bloco centralizado; título (uma linha): centralizado.
  const maior = Math.max(...linhas.map((x) => x.length));
  const xBloco = !centralizar ? `(w-${Math.round(maior * tam * 0.55)})/2` : "(w-text_w)/2";
  for (const [k, linha] of linhas.entries()) {
    const f = `${destino}.titulo${k}.txt`;
    await fs.writeFile(f, linha);
    const y = l.topo ? `h*0.45+${k * altLinha}` : `(h-${blocoAlt})/2+${k * altLinha}`;
    partes.push(
      `drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(f)}':fontsize=${tam}:fontcolor=white:borderw=3:bordercolor=black:alpha='${alfa}':x=${xBloco}:y=${y}`,
    );
  }
  return partes.join(",");
}

/** Quebra um texto em linhas de até `max` caracteres, sem cortar palavras, com linhas de tamanho parecido. */
export function quebrarEmLinhas(texto: string, max: number) {
  const palavras = texto.split(/\s+/).filter(Boolean);
  const total = texto.length;
  const n = Math.max(1, Math.ceil(total / max));
  const alvo = Math.ceil(total / n);
  const linhas: string[] = [];
  let atual = "";
  for (const p of palavras) {
    const junto = atual ? `${atual} ${p}` : p;
    if (atual && (junto.length > max || (atual.length >= alvo && linhas.length < n - 1))) {
      linhas.push(atual);
      atual = p;
    } else atual = junto;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

export type LinhaDoTempo = { anos: number[]; atual: number };

export type Ficha = { titulo: string; linha?: string };

/** Nome ou número que surge sobre a imagem, no canto inferior esquerdo (estilo documentário), deslizando e sumindo. */
async function filtroFicha(f: Ficha, destino: string, largura: number, altura: number, segundos: number) {
  const fonte = await arquivoFonte();
  const ini = Math.min(0.6, segundos * 0.15);
  const fim = Number(Math.max(ini + 1.5, segundos - 0.3).toFixed(2));
  const alfa = `if(lt(t,${ini}),0,if(lt(t,${ini + 0.5}),(t-${ini})/0.5,if(lt(t,${fim - 0.5}),1,if(lt(t,${fim}),(${fim}-t)/0.5,0))))`;
  const desliza = `if(lt(t,${ini}),40,if(lt(t,${ini + 0.6}),40*(1-(t-${ini})/0.6),0))`;
  const x0 = Math.round(largura * 0.07);
  const tamNome = Math.round(altura * 0.068);
  const tamLinha = Math.round(altura * 0.034);
  const yNome = Math.round(altura * 0.7);
  const yLinha = yNome + Math.round(tamNome * 1.25);
  const on = `enable='between(t,${ini + 0.15},${fim - 0.1})'`;
  const nome = `${destino}.ficha.txt`;
  await fs.writeFile(nome, f.titulo.replace(/[\r\n]+/g, " ").trim());
  const partes = [
    `drawbox=x=0:y=${yNome - Math.round(altura * 0.03)}:w=iw*0.62:h=${Math.round(tamNome * 1.25 + (f.linha ? tamLinha * 1.6 : 0) + altura * 0.05)}:color=black@0.45:t=fill:${on}`,
    `drawbox=x=${x0 - Math.round(largura * 0.012)}:y=${yNome - Math.round(altura * 0.01)}:w=${Math.max(4, Math.round(largura * 0.003))}:h=${Math.round(tamNome * 1.15 + (f.linha ? tamLinha * 1.5 : 0))}:color=0xE0B84A:t=fill:${on}`,
    `drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(nome)}':fontsize=${tamNome}:fontcolor=white:borderw=2:bordercolor=black@0.6:alpha='${alfa}':x='${x0}+${desliza}':y=${yNome}`,
  ];
  if (f.linha?.trim()) {
    const linha = `${destino}.ficha2.txt`;
    await fs.writeFile(linha, f.linha.replace(/[\r\n]+/g, " ").trim());
    partes.push(`drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(linha)}':fontsize=${tamLinha}:fontcolor=0xE0B84A:borderw=2:bordercolor=black@0.6:alpha='${alfa}':x='${x0}+(${desliza})*1.5':y=${yLinha}`);
  }
  return partes.join(",");
}

/** Largura e altura de uma imagem. */
async function tamanhoImagem(arquivo: string) {
  const s = await executar("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", arquivo]).catch(() => "");
  const [w, h] = s.trim().split("x").map(Number);
  return w && h ? { w, h } : null;
}

/** Linha do tempo no alto da tela: todos os anos do vídeo como marcas, o ano da cena em destaque (ouro). */
async function filtroLinhaDoTempo(lt: LinhaDoTempo, destino: string, largura: number, altura: number) {
  const fonte = await arquivoFonte();
  const anos = [...new Set(lt.anos)].sort((a, b) => a - b);
  const min = anos[0];
  const max = anos.at(-1)!;
  const x0 = Math.round(largura * 0.12);
  const x1 = Math.round(largura * 0.88);
  const y = Math.round(altura * 0.09);
  const posX = (a: number) => (max === min ? (x0 + x1) / 2 : x0 + ((a - min) / (max - min)) * (x1 - x0));
  const ate = 5.5;
  const alfa = `if(lt(t,0.4),t/0.4,if(lt(t,${ate - 0.5}),1,if(lt(t,${ate}),(${ate}-t)/0.5,0)))`;
  const on = `enable='lt(t,${ate})'`;
  const partes = [
    `drawbox=x=0:y=${y - 46}:w=iw:h=104:color=black@0.45:t=fill:${on}`,
    `drawbox=x=${x0}:y=${y - 2}:w=${x1 - x0}:h=4:color=0xECE3CF@0.7:t=fill:${on}`,
  ];
  for (const a of anos) {
    const x = Math.round(posX(a));
    const atual = a === lt.atual;
    const lado = atual ? 18 : 10;
    partes.push(`drawbox=x=${x - lado / 2}:y=${y - lado / 2}:w=${lado}:h=${lado}:color=${atual ? "0xE0B84A" : "0xECE3CF@0.8"}:t=fill:${on}`);
    // Só o ano da cena em destaque e as pontas (primeiro e último ano), quando não encostam em outro rótulo:
    // anos próximos (1927, 1928...) viravam números sobrepostos.
    const longe = (b: number) => Math.abs(posX(b) - x) > (x1 - x0) * 0.12;
    const ponta = (a === min || a === max) && !atual && longe(lt.atual) && (a === min || longe(min));
    if (atual || ponta) {
      const f = `${destino}.ano${a}.txt`;
      await fs.writeFile(f, String(a));
      const tam = Math.round(altura * (atual ? 0.045 : 0.026));
      partes.push(
        `drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(f)}':fontsize=${tam}:fontcolor=${atual ? "0xE0B84A" : "0xECE3CF"}:borderw=2:bordercolor=black:alpha='${alfa}':x=${x}-text_w/2:y=${y + (atual ? 14 : 12)}`,
      );
    }
  }
  return partes.join(",");
}

/** Clipe com legenda já é a versão final da cena (entra no vídeo sem codificar de novo); sem legenda, é só um passo do meio. */
const codificacao = (pronto: boolean) => (pronto ? ["-preset", "veryfast", "-crf", "21"] : ["-preset", "ultrafast", "-crf", "18"]);

/** Últimos segundos do vídeo, depois da fala: a imagem some devagar, do fim da fala até o preto (Jean, 29/12). */
function filtroFinal(segundos: number, final: number) {
  return `fade=t=out:st=${(segundos - final).toFixed(2)}:d=${(final - 0.15).toFixed(2)}`;
}

/** Um quadro do vídeo, em imagem. */
export async function extrairQuadro(video: string, segundo: number, destino: string) {
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-ss", segundo.toFixed(3), "-i", video, "-frames:v", "1", "-q:v", "2", destino]);
}

export async function clipeDaCena(imagem: string, segundos: number, destino: string, largura: number, altura: number, indice: number, movimento: "zoom-lento" | "nenhum", letreiro?: Letreiro, linhaDoTempo?: LinhaDoTempo, acabamento?: string, ficha?: Ficha, legenda?: string, final = 0) {
  const quadros = Math.max(1, Math.round(segundos * FPS));
  // Imagem muito diferente de 16:9 (retrato, documento, panorama): mostra inteira sobre um fundo desfocado dela mesma,
  // em vez de recortar o meio (que pode cair numa assinatura ou numa borda).
  const dim = await tamanhoImagem(imagem);
  const proporcao = dim ? dim.w / dim.h : largura / altura;
  const doAcervo = await fs.stat(`${imagem}.acervo`).then(() => true, () => false);
  const encaixar = proporcao < 0.95 || proporcao > 2.3 || (doAcervo && proporcao < 1.3) || (altura > largura && (doAcervo || imagem.endsWith(".quadro.jpg")));
  const L2 = largura * 2;
  const A2 = altura * 2;
  const base = encaixar
    ? `split=2[bg][fg];[bg]scale=${L2}:${A2}:force_original_aspect_ratio=increase,crop=${L2}:${A2},boxblur=40:2,eq=brightness=-0.18[bgb];` +
      `[fg]scale=${L2}:${A2}:force_original_aspect_ratio=decrease[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2,setsar=1`
    : `scale=${L2}:${A2}:force_original_aspect_ratio=increase,crop=${L2}:${A2},setsar=1`;
  // Movimento de câmera bem visível e variado: aproximar, afastar e atravessar a imagem (para um lado e para o outro),
  // com aceleração suave. Imagem encaixada (retrato, documento) só aproxima de leve, para não cortar o conteúdo.
  const k = `(1-cos(PI*on/${quadros}))/2`; // 0→1 com início e fim suaves
  const centro = `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
  const tipo = encaixar ? indice % 2 : indice % 4;
  const zm = 0.2;
  const zoomExpr =
    tipo === 0
      ? `z='1+${encaixar ? 0.06 : zm}*${k}':${centro}`
      : tipo === 1
        ? `z='${1 + (encaixar ? 0.06 : zm)}-${encaixar ? 0.06 : zm}*${k}':${centro}`
        : tipo === 2
          ? `z='1.18+0.04*${k}':x='(iw-iw/zoom)*(0.05+0.9*${k})':y='ih/2-(ih/zoom/2)'`
          : `z='1.18+0.04*${k}':x='(iw-iw/zoom)*(0.95-0.9*${k})':y='ih/2-(ih/zoom/2)'`;
  const zoom = movimento === "nenhum" ? `scale=${largura}:${altura}` : `zoompan=${zoomExpr}:d=${quadros}:s=${largura}x${altura}:fps=${FPS}`;
  let filtro = movimento === "nenhum" ? `${base},${zoom},fps=${FPS}` : `${base},${zoom}`;
  if (acabamento) filtro += `,${acabamento}`;
  // Imagem criada por IA diz que é recriação, para não parecer documento da época (só nas geradas desde 28/12/2026).
  if (!doAcervo && (await fs.stat(`${imagem}.recriacao`).then(() => true, () => false)))
    filtro += `,drawtext=fontfile='${await arquivoFonte()}':text='Recriação':fontsize=${Math.round(Math.min(largura, altura) * 0.026)}:fontcolor=white@0.9:box=1:boxcolor=black@0.45:boxborderw=10:x=w-tw-${Math.round(largura * 0.03)}:y=${Math.round(altura * (altura > largura ? 0.12 : 0.045))}`;
  if (letreiro) filtro += `,${await filtroLetreiro(letreiro, destino, largura, altura)}`;
  else if (linhaDoTempo) filtro += `,${await filtroLinhaDoTempo(linhaDoTempo, destino, largura, altura)}`;
  if (ficha && !letreiro) filtro += `,${await filtroFicha(ficha, destino, largura, altura, segundos - final)}`;
  if (final > 0) filtro += `,${filtroFinal(segundos, final)}`;
  if (legenda) filtro += `,subtitles='${path.resolve(legenda)}'`;
  const entrada = movimento === "nenhum" ? ["-loop", "1", "-t", segundos.toFixed(3), "-i", imagem] : ["-i", imagem];
  await executar("ffmpeg", [
    "-y", "-loglevel", "error", ...entrada,
    "-filter_complex", `[0:v]${filtro},format=yuv420p[v]`, "-map", "[v]",
    "-frames:v", String(quadros), "-r", String(FPS),
    "-c:v", "libx264", ...codificacao(!!legenda), destino,
  ]);
}

/** Junta arquivos de mesma codificação, na ordem (concat demuxer, sem recodificar). */
export async function concatenar(arquivos: string[], destino: string) {
  const lista = `${destino}.txt`;
  await fs.writeFile(lista, arquivos.map((a) => `file '${path.resolve(a).replaceAll("'", "'\\''")}'`).join("\n"));
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", destino]);
}

/** Junta as narrações das cenas num WAV só (recodifica para não haver estalos entre os MP3). */
export async function juntarAudios(arquivos: string[], destino: string, segundos?: number[]) {
  const entradas = arquivos.flatMap((a) => ["-i", a]);
  // Com `segundos`, cada áudio ocupa exatamente o tempo do clipe da cena (múltiplo de 1/30 s): som e imagem não se afastam.
  const ajuste = segundos ? segundos.map((s, i) => `[${i}:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${s.toFixed(4)},atrim=0:${s.toFixed(4)},asetpts=PTS-STARTPTS[s${i}];`).join("") : "";
  const filtro = `${ajuste}${arquivos.map((_, i) => (segundos ? `[s${i}]` : `[${i}:a]`)).join("")}concat=n=${arquivos.length}:v=0:a=1[a]`;
  await executar("ffmpeg", ["-y", "-loglevel", "error", ...entradas, "-filter_complex", filtro, "-map", "[a]", "-ar", "44100", "-ac", "2", destino]);
}

function tempoAss(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = (s % 60).toFixed(2).padStart(5, "0");
  return `${h}:${String(m).padStart(2, "0")}:${seg}`;
}

/** Quebra a fala em trechos curtos (até ~7 palavras) para legenda. */
export function trechosDeLegenda(texto: string, maxPalavras = 7) {
  const palavras = texto.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const trechos: string[] = [];
  let atual: string[] = [];
  for (const p of palavras) {
    atual.push(p);
    const fimDeFrase = /[.!?;:]$/.test(p);
    if (atual.length >= maxPalavras || (fimDeFrase && atual.length >= 3)) {
      trechos.push(atual.join(" "));
      atual = [];
    }
  }
  if (atual.length) trechos.push(atual.join(" "));
  return trechos;
}

/**
 * Legendas queimadas no vídeo (formato ASS). O tempo de cada trecho é proporcional ao número de letras
 * dentro da duração real da cena, o que fica bem sincronizado para narração em ritmo constante.
 */
export async function escreverLegendas(cenas: { texto: string; inicio: number; duracao: number; palavras?: { ini: number; fim: number }[] }[], destino: string, largura: number, altura: number) {
  const vertical = altura > largura;
  const tamanho = vertical ? 72 : 58;
  const margem = vertical ? Math.round(altura * 0.28) : 70;
  const linhas: string[] = [];
  for (const c of cenas) {
    const trechos = trechosDeLegenda(c.texto, vertical ? 4 : 7);
    const total = trechos.reduce((a, t) => a + t.length, 0) || 1;
    let t = c.inicio;
    // Com os tempos reais de cada palavra (ElevenLabs), cada trecho aparece quando a voz começa a dizê-lo.
    const nTexto = c.texto.split(/\s+/).filter(Boolean).length;
    const p = c.palavras?.length ? c.palavras : null;
    const tempoDaPalavra = (k: number) => p![Math.min(p!.length - 1, Math.floor((k * p!.length) / Math.max(1, nTexto)))];
    let k = 0;
    trechos.forEach((trecho, n) => {
      const texto = trecho.replace(/[{}\\]/g, "");
      const qtd = trecho.split(" ").filter(Boolean).length;
      let ini: number, fim: number;
      if (p) {
        ini = c.inicio + tempoDaPalavra(k).ini;
        fim = n + 1 < trechos.length ? c.inicio + tempoDaPalavra(k + qtd).ini : Math.min(c.inicio + c.duracao, c.inicio + tempoDaPalavra(k + qtd - 1).fim + 0.4);
      } else {
        ini = t;
        fim = t + (trecho.length / total) * c.duracao;
      }
      linhas.push(`Dialogue: 0,${tempoAss(ini)},${tempoAss(Math.max(fim, ini + 0.3))},Padrao,,0,0,0,,${texto}`);
      t = fim;
      k += qtd;
    });
  }
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${largura}
PlayResY: ${altura}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Padrao,DejaVu Sans,${tamanho},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,4,1,2,80,80,${margem},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${linhas.join("\n")}
`;
  await fs.writeFile(destino, ass);
}

/** Vídeo final: imagem + narração + (música baixa) + (legendas), H.264/AAC pronto para o YouTube. */
export async function montarFinal(op: { video: string; narracao: string; destino: string; legendas?: string; musica?: string; volumeMusica: number; duracao: number; efeitos?: string; copiarVideo?: boolean; /** Segundos só de música no fim, depois da fala. */ final?: number; /** Trecho em que tudo se cala (de, até). */ silencio?: [number, number] }) {
  const pasta = path.dirname(op.video);
  const args = ["-y", "-loglevel", "error", "-i", op.video, "-i", op.narracao];
  if (op.musica) args.push("-stream_loop", "-1", "-i", op.musica);
  const idxFx = op.musica ? 3 : 2;
  if (op.efeitos) args.push("-i", op.efeitos);
  // O filtro de legendas lê o arquivo pelo nome relativo (rodamos dentro da pasta), evitando problemas de escape.
  const v = op.legendas ? `[0:v]subtitles=${path.basename(op.legendas)}[v]` : `[0:v]null[v]`;
  // Níveis medidos (teste:trilha): voz em -16 LUFS; música ~-28 LUFS nas pausas e ~-32 LUFS sob a fala.
  // Antes a música ficava ~-50 LUFS sob a fala (ducking forte + trilha só de graves): ninguém ouvia.
  const ganho = Math.min(1, (0.5 * op.volumeMusica) / 0.18).toFixed(3);
  // Com final só de música, ela cresce quando a fala termina e some devagar, junto com a imagem.
  const final = op.final ?? 0;
  const saida = final > 0 ? Math.max(3, final - 0.5) : 4;
  const volume = final > 0 ? `'${ganho}*(1+0.9*min(1,max(0,(t-${(op.duracao - final).toFixed(2)})/1.5)))':eval=frame` : ganho;
  const a = op.musica
    ? // Ducking suave: a música abaixa uns 5 dB enquanto a voz fala e volta nas pausas; entra e sai com fade.
      // apad: o loudnorm segura ~3 s (look-ahead) e o sidechain perdia esse fim; o -t corta o silêncio extra.
      `[1:a]aresample=44100,apad=pad_dur=4,loudnorm=I=-16:TP=-2,asplit=2[voz][chave];` +
      `[2:a]aresample=44100,loudnorm=I=-16,volume=${volume},afade=t=in:d=3,afade=t=out:st=${Math.max(0, op.duracao - saida).toFixed(2)}:d=${saida}[mus];` +
      `[mus][chave]sidechaincompress=threshold=0.05:ratio=3:attack=80:release=1200[m];` +
      `[voz][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a0]`
    : `[1:a]aresample=44100,apad=pad_dur=4,loudnorm=I=-16:TP=-2[a0]`;
  // Vinhetas dos capítulos: por cima de tudo, sem ducking.
  const fx = op.efeitos
    ? `;[${idxFx}:a]aresample=44100,volume=0.6[fx];[a0][fx]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[a]`
    : `;[a0]alimiter=limit=0.95[a]`;
  const calar = op.silencio ? `;[a]volume='if(between(t,${op.silencio[0]},${op.silencio[1]}),max(0,max(1-(t-${op.silencio[0]})/0.3,(t-${op.silencio[1] - 0.1})/0.1)),1)':eval=frame[b]` : "";
  args.push(
    "-filter_complex", op.copiarVideo ? `${a}${fx}${calar}` : `${v};${a}${fx}${calar}`,
    "-map", op.copiarVideo ? "0:v" : "[v]", "-map", calar ? "[b]" : "[a]",
    ...(op.copiarVideo ? ["-c:v", "copy"] : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"]),
    // Sem -shortest: o loudnorm segura ~3 s de áudio (look-ahead) e o -shortest cortava o fim da narração.
    "-c:a", "aac", "-b:a", "192k", "-t", op.duracao.toFixed(3), "-movflags", "+faststart",
    path.resolve(op.destino),
  );
  await executar("ffmpeg", args.map((x) => (x === op.video || x === op.narracao || x === op.musica || x === op.efeitos ? path.resolve(x) : x)), pasta);
}

/** Capa 1280x720: imagem escurecida embaixo + texto grande com contorno. */
export type EstiloCapa = { moldura?: string; fonte?: string; corTexto: string; corDestaque: string; /** Maior letra permitida (padrão 128). */ tamanhoMax?: number; /** Linha pequena embaixo: o lugar, a pessoa ou o tema da história. */ subtitulo?: string };

/** Altura da letra maiúscula em relação ao tamanho da fonte. */
const ALTURA_MAIUSCULA = 0.86;

/** Quebra o texto da capa em até 3 linhas: a última palavra (a da curiosidade) sozinha embaixo, em destaque. */
export function linhasDaCapa(texto: string) {
  const p = texto.replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/g, " ").toUpperCase().split(/\s+/).filter(Boolean);
  if (p.length <= 1) return p;
  const ultima = p.pop()!;
  if (p.length <= 1) return [...p, ultima];
  // Divide o resto em 2 linhas com tamanhos parecidos.
  let melhor = 1;
  let dif = Infinity;
  for (let k = 1; k < p.length; k++) {
    const d = Math.abs(p.slice(0, k).join(" ").length - p.slice(k).join(" ").length);
    if (d < dif) [melhor, dif] = [k, d];
  }
  return [p.slice(0, melhor).join(" "), p.slice(melhor).join(" "), ultima];
}

/**
 * Miniatura 1280x720: imagem da história ao fundo, moldura da marca por cima (degradê, borda, emblema) e o texto
 * à direita, em caixa alta, com a última palavra em destaque. Sem moldura, faz uma faixa escura simples.
 */
export async function montarCapa(imagem: string, texto: string, destino: string, estilo?: EstiloCapa) {
  const fonte = estilo?.fonte ? path.resolve(estilo.fonte) : await arquivoFonte();
  const linhas = linhasDaCapa(texto);
  const maior = Math.max(...linhas.map((l) => l.length), 1);
  const tamanho = Math.max(64, Math.min(estilo?.tamanhoMax ?? 128, Math.floor(640 / (maior * 0.5))));
  const altLinha = Math.round(tamanho * 1.15);
  const sub = (estilo?.subtitulo ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/g, " ").trim();
  const tamSub = Math.min(48, Math.floor(620 / (Math.max(sub.length, 1) * 0.45)));
  const topo = Math.round((720 - linhas.length * altLinha - (sub ? tamSub * 1.6 : 0)) / 2) - 10;
  // As linhas se apoiam na base das letras: medir pelo topo empurrava para baixo a linha com acento (É, Ã).
  const base = Math.round(tamanho * ALTURA_MAIUSCULA);
  const textos = await Promise.all(
    linhas.map(async (l, i) => {
      const f = `${destino}.linha${i}.txt`;
      await fs.writeFile(f, l);
      const cor = i === linhas.length - 1 && linhas.length > 1 ? (estilo?.corDestaque ?? "0xE0B84A") : (estilo?.corTexto ?? "white");
      return `drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(f)}':fontsize=${tamanho}:fontcolor=${cor.replace("#", "0x")}:borderw=6:bordercolor=black:x=w-text_w-50:y=${topo + i * altLinha + base}-ascent`;
    }),
  );
  if (sub) {
    const f = `${destino}.sub.txt`;
    await fs.writeFile(f, sub);
    const y = topo + linhas.length * altLinha + Math.round(tamSub * 1.25);
    textos.push(`drawtext=expansion=none:fontfile='${fonte}':textfile='${path.resolve(f)}':fontsize=${tamSub}:fontcolor=${(estilo?.corTexto ?? "white").replace("#", "0x")}:borderw=4:bordercolor=black:x=w-text_w-50:y=${y}-ascent`);
  }
  const fundo = "[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1[f]";
  const moldura = estilo?.moldura ? path.resolve(estilo.moldura) : "";
  const temMoldura = moldura && (await fs.stat(moldura).then(() => true, () => false));
  const filtro = temMoldura
    ? `${fundo};[1:v]scale=1280:720[m];[f][m]overlay=0:0,${textos.join(",")}`
    : `${fundo};[f]drawbox=x=iw*0.45:y=0:w=iw*0.55:h=ih:color=black@0.6:t=fill,${textos.join(",")}`;
  const entradas = temMoldura ? ["-i", imagem, "-i", moldura] : ["-i", imagem];
  await executar("ffmpeg", ["-y", "-loglevel", "error", ...entradas, "-filter_complex", filtro, "-frames:v", "1", "-q:v", "2", destino]);
}

/**
 * Trilha ambiente sintética (sem direitos autorais): drone grave em lá menor com ruído marrom e eco,
 * para dar clima de mistério quando o canal ainda não tem músicas próprias.
 */
export async function trilhaSintetica(duracao: number, destino: string) {
  // Trilha de mistério audível em qualquer alto-falante (celular e notebook não reproduzem graves abaixo de ~150 Hz):
  // acordes lentos (Lá menor, Fá, Ré menor, Mi) em região média, arpejo suave tipo caixinha e um grave por baixo.
  const d = Math.ceil(duracao + 2);
  const T = 8; // segundos por acorde
  const acordes = [
    [220.0, 261.63, 329.63], // Am
    [174.61, 220.0, 261.63], // F
    [146.83, 174.61, 220.0], // Dm
    [164.81, 207.65, 246.94], // E
  ];
  const c = `mod(floor(t/${T}),4)`;
  const nota = (k: number, mult = 1) =>
    `(${acordes.map((a, i) => `between(${c},${i},${i})*${(a[k] * mult).toFixed(2)}`).join("+")})`;
  // Envelope do acorde: entra e sai em 1,5 s para não estalar na troca.
  const env = `min(1,min(mod(t,${T})/1.5,(${T}-mod(t,${T}))/1.5))`;
  const pad = [0, 1, 2].map((k) => `sin(2*PI*${nota(k)}*t)+0.5*sin(2*PI*${nota(k)}*1.003*t)`).join("+");
  // Arpejo: uma nota a cada 0,75 s (fundamental, terça, quinta, terça), uma oitava acima, com decaimento.
  const passo = 0.75;
  const idx = `mod(floor(t/${passo}),4)`;
  const freqArp = `(between(${idx},0,0)*${nota(0, 2)}+between(${idx},1,1)*${nota(1, 2)}+between(${idx},2,2)*${nota(2, 2)}+between(${idx},3,3)*${nota(1, 2)})`;
  const arp = `exp(-3.5*mod(t,${passo}))*min(1,mod(t,${passo})*80)*sin(2*PI*${freqArp}*t)`;
  const grave = `sin(2*PI*${nota(0, 0.5)}*t)`;
  const expr = `0.05*${env}*(${pad})+0.09*${arp}+0.03*${env}*${grave}`;
  await executar("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "lavfi", "-i", `aevalsrc='${expr}':s=44100:d=${d}`,
    "-f", "lavfi", "-i", `anoisesrc=color=pink:amplitude=0.02:duration=${d}`,
    "-filter_complex",
    "[1]highpass=f=400,lowpass=f=3000[ar];[0][ar]amix=inputs=2:normalize=0," +
      "aecho=0.8:0.7:450|900|1600:0.35|0.25|0.15,lowpass=f=6000,highpass=f=70,loudnorm=I=-16:TP=-2[a]",
    "-map", "[a]", "-ac", "2", "-ar", "44100", "-b:a", "128k", path.resolve(destino),
  ]);
}

/** Vinheta sintética de capítulo (sem direitos): pancada grave + brilho metálico + sopro, ~3 s com eco. */
export async function vinhetaSintetica(destino: string) {
  const filtro =
    "[0]volume='0.9*exp(-2.2*t)':eval=frame[boom];" +
    "[1]volume='0.25*exp(-1.4*t)':eval=frame[t1];[2]volume='0.18*exp(-1.1*t)':eval=frame[t2];" +
    "[3]highpass=f=600,lowpass=f=5000,volume='0.35*min(t/0.5,1)*if(lt(t,0.6),1,exp(-6*(t-0.6)))':eval=frame[sopro];" +
    "[sopro]adelay=0|0[s];[boom]adelay=550|550[b];[t1]adelay=550|550[x1];[t2]adelay=600|600[x2];" +
    "[s][b][x1][x2]amix=inputs=4:normalize=0,aecho=0.8:0.5:300|700:0.35|0.2,loudnorm=I=-16:TP=-2[a]";
  await executar("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "lavfi", "-i", "sine=frequency=48:duration=3.2",
    "-f", "lavfi", "-i", "sine=frequency=659.25:duration=3.2",
    "-f", "lavfi", "-i", "sine=frequency=783.99:duration=3.2",
    "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.6:duration=3.2",
    "-filter_complex", filtro, "-map", "[a]", "-ac", "2", "-ar", "44100", "-t", "3.4", path.resolve(destino),
  ]);
}

/** Faixa só com as vinhetas, cada uma no início de um capítulo. */
export async function faixaDeVinhetas(vinheta: string, inicios: number[], duracaoTotal: number, destino: string, volume = 0.8) {
  const args = ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `anullsrc=r=44100:cl=stereo:d=${duracaoTotal.toFixed(2)}`];
  inicios.forEach(() => args.push("-i", path.resolve(vinheta)));
  const atrasos = inicios.map((s, i) => `[${i + 1}:a]aresample=44100,volume=${volume},adelay=${Math.round(s * 1000)}|${Math.round(s * 1000)}[v${i}]`).join(";");
  const filtro = `${atrasos};[0:a]${inicios.map((_, i) => `[v${i}]`).join("")}amix=inputs=${inicios.length + 1}:duration=first:normalize=0[a]`;
  args.push("-filter_complex", filtro, "-map", "[a]", "-t", duracaoTotal.toFixed(2), path.resolve(destino));
  await executar("ffmpeg", args);
}

/** Acrescenta silêncio no começo de um áudio (respiro para a vinheta e o título do capítulo). */
export async function comPausaNoInicio(audio: string, segundos: number, destino: string) {
  const ms = Math.round(segundos * 1000);
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", path.resolve(audio), "-af", `adelay=${ms}|${ms}`, "-ar", "44100", path.resolve(destino)]);
}

/** Abertura: `espera` s de silêncio (só música e vinheta), o título falado, um respiro e depois a fala da 1ª cena. */
export async function comAbertura(titulo: string, cena: string, espera: number, respiro: number, destino: string) {
  const ms = Math.round(espera * 1000);
  const fmt = "aresample=44100,aformat=sample_fmts=fltp:channel_layouts=mono";
  await executar("ffmpeg", [
    "-y", "-loglevel", "error", "-i", path.resolve(titulo), "-i", path.resolve(cena),
    "-filter_complex", `[0:a]${fmt},adelay=${ms}:all=1,apad=pad_dur=${respiro}[t];[1:a]${fmt}[c];[t][c]concat=n=2:v=0:a=1[a]`,
    "-map", "[a]", "-ar", "44100", "-ac", "1", path.resolve(destino),
  ]);
}

/**
 * Cena com clipe animado: estica o clipe até a duração da narração (câmera lenta de até 1,6x)
 * e congela o último quadro se ainda faltar tempo. Mantém letreiro/linha do tempo como nas cenas paradas.
 */
export async function clipeDeVideo(video: string, segundos: number, destino: string, largura: number, altura: number, letreiro?: Letreiro, linhaDoTempo?: LinhaDoTempo, acabamento?: string, ficha?: Ficha, legenda?: string, final = 0) {
  const original = await duracao(video);
  const fator = Math.min(1.6, Math.max(1, (segundos - final) / original));
  // No final do vídeo, o desenho já traz o próprio corte para o preto nos últimos décimos: parar antes dele deixa a imagem
  // inteira na tela para sumir devagar durante os segundos do final.
  const corte = final > 0 ? Math.min(0.5, original * fator * 0.1) : 0;
  const sobra = Math.max(0, segundos - original * fator + corte);
  let filtro =
    `setpts=${fator.toFixed(4)}*PTS,fps=${FPS}${corte ? `,trim=end=${(original * fator - corte).toFixed(3)}` : ""},scale=${largura}:${altura}:force_original_aspect_ratio=increase,crop=${largura}:${altura},setsar=1` +
    (sobra > 0 ? `,tpad=stop_mode=clone:stop_duration=${(sobra + 0.1).toFixed(3)}` : "") +
    (acabamento ? `,${acabamento}` : "");
  if (letreiro) filtro += `,${await filtroLetreiro(letreiro, destino, largura, altura)}`;
  else if (linhaDoTempo) filtro += `,${await filtroLinhaDoTempo(linhaDoTempo, destino, largura, altura)}`;
  if (ficha && !letreiro) filtro += `,${await filtroFicha(ficha, destino, largura, altura, segundos - final)}`;
  if (final > 0) filtro += `,${filtroFinal(segundos, final)}`;
  if (legenda) filtro += `,subtitles='${path.resolve(legenda)}'`;
  const quadros = Math.max(1, Math.round(segundos * FPS));
  await executar("ffmpeg", [
    "-y", "-loglevel", "error", "-i", video, "-an",
    "-filter_complex", `[0:v]${filtro},format=yuv420p[v]`, "-map", "[v]",
    "-frames:v", String(quadros), "-r", String(FPS),
    "-c:v", "libx264", ...codificacao(!!legenda), destino,
  ]);
}

/**
 * Prévia leve do vídeo para assistir no painel antes de enviar ao YouTube.
 * Cabe no limite de 50 MB por arquivo do Supabase Storage grátis: a taxa de bits é calculada pela duração.
 */
export async function gerarPrevia(video: string, destino: string, segundos: number, limiteMb = 45) {
  const audioK = 64;
  const totalK = Math.floor((limiteMb * 8 * 1000) / Math.max(1, segundos));
  const videoK = Math.max(150, Math.min(900, totalK - audioK - 20));
  const altura = videoK >= 400 ? 480 : 360;
  await executar("ffmpeg", [
    "-y", "-loglevel", "error", "-i", video,
    "-vf", `scale=-2:${altura}`, "-c:v", "libx264", "-preset", "veryfast",
    "-b:v", `${videoK}k`, "-maxrate", `${videoK}k`, "-bufsize", `${videoK * 2}k`,
    "-c:a", "aac", "-b:a", `${audioK}k`, "-ac", "1", "-movflags", "+faststart", destino,
  ]);
  return destino;
}

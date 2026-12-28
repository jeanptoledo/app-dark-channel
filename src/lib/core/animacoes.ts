/**
 * Animações feitas por código, sem IA de vídeo: mapa com a rota se desenhando, linha do tempo e documento com trecho
 * destacado. Cada animação é uma página HTML/SVG com uma função quadro(t); o Chromium tira um JPEG por quadro e o
 * FFmpeg junta tudo num MP4 do mesmo formato das outras cenas.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { Animacao, DirecaoArte } from "./tipos";

const FPS = 30;

type Cores = { fundo: string; papel: string; mar: string; tinta: string; destaque: string; agua: string };

/** Cores da animação a partir da paleta do vídeo (mantém o visual do canal quando não há direção de arte). */
export function coresDaAnimacao(d?: DirecaoArte | null): Cores {
  const base: Cores = { fundo: "#0F2219", papel: "#E9DFC7", mar: "#AEB8A8", tinta: "#2B2418", destaque: "#B8862B", agua: "#6F8F8C" };
  const hex = (d?.paleta ?? []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (hex.length < 3) return base;
  const lum = (c: string) => {
    const n = parseInt(c.slice(1), 16);
    return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  };
  const ord = [...hex].sort((a, b) => lum(a) - lum(b));
  const sat = (c: string) => {
    const n = parseInt(c.slice(1), 16);
    const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return Math.max(r, g, b) - Math.min(r, g, b);
  };
  const destaque = [...hex].filter((c) => lum(c) > 60 && lum(c) < 200).sort((a, b) => sat(b) - sat(a))[0] ?? base.destaque;
  return { ...base, fundo: ord[0], tinta: lum(ord[0]) < 50 ? ord[0] : base.tinta, destaque };
}

let mundo: string | null = null;
export async function dadosDoMapa() {
  if (!mundo) mundo = await fs.readFile(path.join(process.cwd(), "assets/mapas/mundo-50m.json"), "utf8");
  return mundo;
}

function navegador() {
  const candidatos = [process.env.CHROME_PATH, "/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium"].filter(Boolean) as string[];
  return candidatos;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Página HTML da animação. Os dados vão como JSON; quadro(t) desenha o instante t (segundos). */
async function pagina(a: Animacao, segundos: number, largura: number, altura: number, c: Cores) {
  const dados = JSON.stringify({ a, segundos, largura, altura, c });
  const comum = `
  <style>
    html,body{margin:0;padding:0;background:${c.fundo};overflow:hidden}
    #palco{position:relative;width:${largura}px;height:${altura}px;overflow:hidden;font-family:"DejaVu Serif",Georgia,serif}
    .vinheta{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.55) 100%)}
    .grao{position:absolute;inset:0;pointer-events:none;opacity:.10;mix-blend-mode:multiply}
  </style>
  <svg width="0" height="0" style="position:absolute"><filter id="papel"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 .35  0 0 0 0 .28  0 0 0 0 .18  0 0 0 .9 0"/></filter></svg>`;
  const S = largura / 1920;

  if (a.tipo === "mapa") {
    return `<!doctype html><html><head><meta charset="utf-8">${comum}</head><body><div id="palco">
<svg id="m" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}"></svg>
<svg class="grao" width="${largura}" height="${altura}"><rect width="100%" height="100%" filter="url(#papel)"/></svg>
<div class="vinheta"></div>
<div id="cartucho" style="position:absolute;left:${70 * S}px;top:${60 * S}px;padding:${18 * S}px ${30 * S}px;background:${c.papel};border:${3 * S}px double ${c.tinta};color:${c.tinta};font-size:${44 * S}px;letter-spacing:.02em;box-shadow:0 ${6 * S}px ${24 * S}px rgba(0,0,0,.35);max-width:${900 * S}px">${esc(a.titulo)}</div>
</div>
<script>
const D=${dados};const W=${await dadosDoMapa()};
const {a,c,largura:L,altura:H}=D;const S=${S};
const pts=a.pontos;
let mnx=Math.min(...pts.map(p=>p.lon)),mxx=Math.max(...pts.map(p=>p.lon)),mny=Math.min(...pts.map(p=>p.lat)),mxy=Math.max(...pts.map(p=>p.lat));
const cx=(mnx+mxx)/2,cy=(mny+mxy)/2,k0=Math.cos(cy*Math.PI/180);
let sx=Math.max((mxx-mnx)*k0,6),sy=Math.max(mxy-mny,6);
// margem: o percurso ocupa ~60% da tela; o cartucho fica no canto
const esc=Math.min(L*0.6/sx,H*0.6/sy);
const X=lon=>L/2+(lon-cx)*k0*esc, Y=lat=>H/2+40*S-(lat-cy)*esc;
const vis=(r)=>r.some(([x,y])=>{const px=X(x),py=Y(y);return px>-L&&px<2*L&&py>-H&&py<2*H});
const d=(r,fecha)=>r.map((p,i)=>(i?'L':'M')+X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join('')+(fecha?'Z':'');
const svg=document.getElementById('m');
let h='<rect width="'+L+'" height="'+H+'" fill="'+c.mar+'"/>';
// linhas de grade (meridianos e paralelos) como num mapa antigo
for(let g=-180;g<=180;g+=5){h+='<path d="M'+X(g)+',0V'+H+'" stroke="'+c.tinta+'" stroke-opacity=".10" stroke-width="'+1*S+'"/>'}
for(let g=-80;g<=80;g+=5){h+='<path d="M0,'+Y(g)+'H'+L+'" stroke="'+c.tinta+'" stroke-opacity=".10" stroke-width="'+1*S+'"/>'}
h+='<g id="terra">';
for(const r of W.terra) if(vis(r)) h+='<path d="'+d(r,true)+'" fill="'+c.papel+'" stroke="'+c.tinta+'" stroke-opacity=".55" stroke-width="'+1.6*S+'"/>';
for(const r of W.lagos) if(vis(r)) h+='<path d="'+d(r,true)+'" fill="'+c.agua+'" fill-opacity=".45"/>';
for(const r of W.rios) if(vis(r.p)) h+='<path d="'+d(r.p,false)+'" fill="none" stroke="'+c.agua+'" stroke-opacity=".8" stroke-width="'+1.6*S+'"/>';
h+='</g>';
// rota com curvas suaves
let rota='M'+X(pts[0].lon)+','+Y(pts[0].lat);
for(let i=1;i<pts.length;i++){const x0=X(pts[i-1].lon),y0=Y(pts[i-1].lat),x1=X(pts[i].lon),y1=Y(pts[i].lat);const mx=(x0+x1)/2-(y1-y0)*.12,my=(y0+y1)/2+(x1-x0)*.12;rota+='Q'+mx+','+my+' '+x1+','+y1}
h+='<path id="sombra" d="'+rota+'" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="'+10*S+'" stroke-linecap="round"/>';
h+='<path id="rota" d="'+rota+'" fill="none" stroke="'+c.destaque+'" stroke-width="'+6*S+'" stroke-linecap="round"/>';
h+='<g id="pontos"></g>';
h+='<g transform="translate('+(L-150*S)+','+(H-150*S)+')" opacity=".7"><circle r="'+60*S+'" fill="none" stroke="'+c.tinta+'" stroke-width="'+2*S+'"/><path d="M0,'+(-75*S)+'L'+12*S+',0L0,'+75*S+'L'+(-12*S)+',0Z" fill="'+c.tinta+'"/><text y="'+(-85*S)+'" text-anchor="middle" font-size="'+28*S+'" fill="'+c.tinta+'">N</text></g>';
svg.innerHTML=h;
const rotaEl=document.getElementById('rota'),sombra=document.getElementById('sombra');
const comp=rotaEl.getTotalLength();
// fração do percurso em que cada ponto é alcançado
const fr=[0];{let acc=0;const tmp=document.createElementNS('http://www.w3.org/2000/svg','path');svg.appendChild(tmp);
for(let i=1;i<pts.length;i++){let seg='M'+X(pts[0].lon)+','+Y(pts[0].lat);for(let j=1;j<=i;j++){const x0=X(pts[j-1].lon),y0=Y(pts[j-1].lat),x1=X(pts[j].lon),y1=Y(pts[j].lat);seg+='Q'+((x0+x1)/2-(y1-y0)*.12)+','+((y0+y1)/2+(x1-x0)*.12)+' '+x1+','+y1}tmp.setAttribute('d',seg);fr.push(tmp.getTotalLength()/comp)}tmp.remove()}
const g=document.getElementById('pontos');
// rótulo acima ou abaixo do ponto, para não encostar no rótulo de um ponto vizinho
const lado=pts.map(()=>-1);
for(let i=1;i<pts.length;i++){for(let j=0;j<i;j++){const dx=Math.abs(X(pts[i].lon)-X(pts[j].lon)),dy=Math.abs(Y(pts[i].lat)-Y(pts[j].lat));if(dx<360*S&&dy<90*S&&lado[j]===lado[i])lado[i]=-lado[i]}}
g.innerHTML=pts.map((p,i)=>'<g id="p'+i+'" opacity="0"><circle cx="'+X(p.lon)+'" cy="'+Y(p.lat)+'" r="'+11*S+'" fill="'+c.destaque+'" stroke="'+c.tinta+'" stroke-width="'+3*S+'"/>'+
 '<text x="'+X(p.lon)+'" y="'+(lado[i]<0?Y(p.lat)-24*S:Y(p.lat)+58*S)+'" text-anchor="middle" font-size="'+34*S+'" fill="'+c.tinta+'" stroke="'+c.papel+'" stroke-width="'+7*S+'" paint-order="stroke" font-weight="bold">'+p.nome.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</text>'+
 (p.ano?'<text x="'+X(p.lon)+'" y="'+(lado[i]<0?Y(p.lat)+50*S:Y(p.lat)+94*S)+'" text-anchor="middle" font-size="'+28*S+'" fill="'+c.tinta+'" stroke="'+c.papel+'" stroke-width="'+6*S+'" paint-order="stroke">'+p.ano+'</text>':'')+'</g>').join('');
const ease=x=>x<0?0:x>1?1:x<.5?2*x*x:1-Math.pow(-2*x+2,2)/2;
window.quadro=t=>{
  const T=D.segundos, ini=.6, fim=Math.max(ini+1.5,T*.75);
  const p=ease((t-ini)/(fim-ini));
  // a rota tracejada aparece progressivamente (máscara pelo comprimento)
  const vis=comp*p+0.01;
  rotaEl.setAttribute('stroke-dasharray', vis+' '+comp);
  sombra.setAttribute('stroke-dasharray', vis+' '+comp);
  pts.forEach((q,i)=>{const e=document.getElementById('p'+i);e.setAttribute('opacity',i===0?Math.min(1,t/ini):Math.max(0,Math.min(1,(p-fr[i]+.08)*10)))});
  const z=1+.06*Math.min(1,t/T);
  svg.style.transform='scale('+z+')';svg.style.transformOrigin='50% 55%';
  document.getElementById('palco').style.opacity=Math.min(1,t/.35);
};
</script></body></html>`;
  }

  if (a.tipo === "linha_do_tempo") {
    const ev = a.eventos.slice(0, 6);
    // Até 4 marcos cabem todos acima da linha; com mais, alternam. Largos o bastante para o texto não descer até a legenda.
    const alterna = ev.length > 4;
    const espaco = (largura / S - 280) / ev.length;
    const larg = Math.min(500, alterna ? 2 * espaco - 50 : espaco - 40);
    return `<!doctype html><html><head><meta charset="utf-8">${comum}
<style>
 #t{position:absolute;left:0;right:0;top:${80 * S}px;text-align:center;color:${c.papel};font-size:${54 * S}px;letter-spacing:.03em}
 #linha{position:absolute;left:${140 * S}px;top:${560 * S}px;height:${5 * S}px;background:${c.destaque};width:0}
 .ev{position:absolute;width:${larg * S}px;margin-left:${(-larg / 2) * S}px;text-align:center;color:${c.papel};opacity:0}
 .ano{font-size:${64 * S}px;color:${c.destaque};font-weight:bold}
 .txt{font-size:${32 * S}px;line-height:1.25;margin-top:${10 * S}px}
 .dot{position:absolute;width:${26 * S}px;height:${26 * S}px;border-radius:50%;background:${c.destaque};border:${5 * S}px solid ${c.papel};margin:${-15 * S}px 0 0 ${-15 * S}px;top:${562 * S}px;transform:scale(0)}
</style></head><body><div id="palco" style="background:radial-gradient(ellipse at 50% 40%, ${c.fundo}cc, ${c.fundo})">
<svg class="grao" width="${largura}" height="${altura}" style="opacity:.18"><rect width="100%" height="100%" filter="url(#papel)"/></svg>
<div id="t">${esc(a.titulo)}</div><div id="linha"></div>
${ev
  .map((e, i) => {
    const x = 140 * S + ((largura - 280 * S) * (i + 0.5)) / ev.length;
    const acima = !alterna || i % 2 === 0;
    return `<div class="dot" id="d${i}" style="left:${x}px"></div><div class="ev" id="e${i}" style="left:${x}px;${acima ? `bottom:${altura - 520 * S}px` : `top:${610 * S}px`}">${acima ? "" : `<div class="ano">${esc(e.ano)}</div>`}<div class="txt">${esc(e.texto)}</div>${acima ? `<div class="ano">${esc(e.ano)}</div>` : ""}</div>`;
  })
  .join("")}
<div class="vinheta"></div></div>
<script>
const D=${dados};const n=${ev.length};const L=D.largura,S=${S};
window.quadro=t=>{
  const T=D.segundos;
  document.getElementById('palco').style.opacity=Math.min(1,t/.35);
  const pl=Math.min(1,Math.max(0,(t-.3)/1.0));
  document.getElementById('linha').style.width=((L-280*S)*pl)+'px';
  const passo=Math.max(.6,(T*.8-1.3)/n);
  for(let i=0;i<n;i++){const k=Math.max(0,Math.min(1,(t-1.3-i*passo)/.5));
    document.getElementById('e'+i).style.opacity=k;document.getElementById('e'+i).style.transform='translateY('+((1-k)*20*S)+'px)';
    document.getElementById('d'+i).style.transform='scale('+(k<1?k*1.3:1)+')';}
};
</script></body></html>`;
  }

  // documento
  const trecho = a.trecho.trim();
  const i0 = a.destaque ? trecho.toLowerCase().indexOf(a.destaque.trim().toLowerCase()) : -1;
  const corpo = i0 >= 0 ? `${esc(trecho.slice(0, i0))}<mark id="mk">${esc(trecho.slice(i0, i0 + a.destaque.trim().length))}</mark>${esc(trecho.slice(i0 + a.destaque.trim().length))}` : esc(trecho);
  return `<!doctype html><html><head><meta charset="utf-8">${comum}
<style>
 #folha{position:absolute;left:50%;top:50%;width:${1180 * S}px;transform:translate(-50%,-50%) rotate(-1deg);background:${c.papel};color:${c.tinta};padding:${70 * S}px ${90 * S}px;box-shadow:0 ${20 * S}px ${60 * S}px rgba(0,0,0,.55)}
 #folha:before{content:"";position:absolute;inset:${18 * S}px;border:${2 * S}px solid ${c.tinta};opacity:.35;pointer-events:none}
 #tit{font-size:${40 * S}px;text-align:center;letter-spacing:.04em;margin-bottom:${34 * S}px;text-transform:uppercase}
 #corpo{font-size:${42 * S}px;line-height:1.5;font-style:italic}
 #corpo span{opacity:0}
 mark{background:linear-gradient(${c.destaque}88,${c.destaque}88) no-repeat 0 85%;background-size:0% 45%;color:inherit;font-weight:bold}
 #fonte{margin-top:${34 * S}px;text-align:right;font-size:${28 * S}px;opacity:.75}
</style></head><body><div id="palco" style="background:${c.fundo}">
<div id="folha"><svg class="grao" style="opacity:.22" width="100%" height="100%"><rect width="100%" height="100%" filter="url(#papel)"/></svg>
<div id="tit">${esc(a.titulo)}</div><div id="corpo">“${corpo}”</div><div id="fonte">${esc(a.fonte)}</div></div>
<div class="vinheta"></div></div>
<script>
const D=${dados};
// cada palavra vira um span para aparecer aos poucos (sem quebrar a marcação)
const corpo=document.getElementById('corpo');
function envolver(no){for(const f of [...no.childNodes]){if(f.nodeType===3){const fr=document.createDocumentFragment();f.textContent.split(/(\\s+)/).forEach(w=>{if(!w)return;if(/^\\s+$/.test(w)){fr.appendChild(document.createTextNode(w))}else{const s=document.createElement('span');s.textContent=w;fr.appendChild(s)}});f.replaceWith(fr)}else envolver(f)}}
envolver(corpo);
const ws=[...corpo.querySelectorAll('span')];
window.quadro=t=>{
  const T=D.segundos;
  document.getElementById('palco').style.opacity=Math.min(1,t/.35);
  const fimTexto=Math.max(1.2,T*.5);
  ws.forEach((w,i)=>{w.style.opacity=Math.max(0,Math.min(1,(t-.4-(i/ws.length)*(fimTexto-.4))/.25))});
  const mk=document.getElementById('mk');
  if(mk){const k=Math.max(0,Math.min(1,(t-fimTexto-.2)/1.0));mk.style.backgroundSize=(k*100)+'% 45%'}
  const z=1+.05*Math.min(1,t/T);
  document.getElementById('folha').style.transform='translate(-50%,-50%) rotate(-1deg) scale('+z+')';
};
</script></body></html>`;
}

/** Renderiza a animação em MP4 (libx264, yuv420p, 30 fps) com a duração exata da cena. */
export async function renderizarAnimacao(a: Animacao, segundos: number, destino: string, largura: number, altura: number, direcao?: DirecaoArte | null, htmlProprio?: string, /** Pasta das imagens que a página usa. */ base?: string) {
  const { chromium } = await import("playwright-core");
  const html = htmlProprio ?? (await pagina(a, segundos, largura, altura, coresDaAnimacao(direcao)));
  const arquivoHtml = `${destino}.html`;
  await fs.writeFile(arquivoHtml, base ? `<!doctype html><base href="file://${path.resolve(base)}/"><script>window.SEGUNDOS=${segundos}</script>${html}` : html);
  let erro: unknown;
  for (const exe of navegador()) {
    if (!(await fs.stat(exe).then(() => true, () => false))) continue;
    const nav = await chromium.launch({ executablePath: exe, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none", ...(base ? ["--allow-file-access-from-files"] : [])] }).catch((e) => ((erro = e), null));
    if (!nav) continue;
    try {
      const pag = await nav.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: 1 });
      await pag.goto(`file://${path.resolve(arquivoHtml)}`);
      await pag.waitForFunction(() => typeof (window as unknown as { quadro?: unknown }).quadro === "function", null, { timeout: 15_000 });
      // Desenho com imagens: espera todas carregarem.
      await pag.evaluate(() => (window as unknown as { pronto?: () => Promise<unknown> }).pronto?.());
      const quadros = Math.max(1, Math.round(segundos * FPS));
      const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-vf", `scale=${largura}:${altura},format=yuv420p`, "-r", String(FPS), "-frames:v", String(quadros), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "18", destino], { stdio: ["pipe", "ignore", "pipe"] });
      let stderr = "";
      ff.stderr.on("data", (d) => (stderr += d));
      const fim = new Promise<void>((ok, falha) => ff.on("close", (c) => (c === 0 ? ok() : falha(new Error(`ffmpeg ${c}: ${stderr.slice(0, 300)}`)))));
      for (let q = 0; q < quadros; q++) {
        await pag.evaluate((t) => (window as unknown as { quadro: (t: number) => void }).quadro(t), q / FPS);
        const jpg = await pag.screenshot({ type: "jpeg", quality: 90 });
        if (!ff.stdin.write(jpg)) await new Promise((ok) => ff.stdin.once("drain", ok));
      }
      ff.stdin.end();
      await fim;
      await fs.rm(arquivoHtml, { force: true });
      return;
    } finally {
      await nav.close();
    }
  }
  throw new Error(`animação: nenhum navegador disponível (${erro instanceof Error ? erro.message.slice(0, 160) : "não encontrado"})`);
}

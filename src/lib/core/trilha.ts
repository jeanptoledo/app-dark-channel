import fs from "node:fs/promises";
import path from "node:path";
import { executar } from "./processo";
import { NOMES_CLIMAS, type Clima, type Emocao } from "./climas";

const TAXA = 44100;
/** Acorde: semitons a partir da tônica do clima. */
type Acorde = number[];
const m = (r: number): Acorde => [r, r + 3, r + 7];
const M = (r: number): Acorde => [r, r + 4, r + 7];
type Receita = { tonica: number; compasso: number; ciclos: Acorde[][] };
const RECEITAS: Record<Clima, Receita> = {
  arquivo: { tonica: 57, compasso: 7.2, ciclos: [[m(0), M(-4), M(3), M(-2)], [m(5), m(0), M(-5), m(0)], [M(-4), M(-2), m(0), m(0)]] },
  caixinha: { tonica: 62, compasso: 6, ciclos: [[m(0), M(-2), M(-4), M(-5)], [m(5), M(-2), M(3), M(-5)], [m(0), m(5), M(-4), M(-5)]] },
  selva: { tonica: 52, compasso: 8, ciclos: [[m(0), m(0), M(-2), m(0)], [M(3), M(-2), m(0), m(0)], [m(5), m(0), M(-2), m(0)]] },
  cordas: { tonica: 48, compasso: 6.4, ciclos: [[m(0), M(-4), m(5), M(-5)], [m(0), M(1), m(0), M(-5)], [M(3), M(-2), M(-4), M(-5)]] },
  viola: { tonica: 50, compasso: 5.6, ciclos: [[m(0), M(5), m(0), M(-2)], [M(3), M(5), m(0), m(0)], [m(-5), M(-2), M(5), m(0)]] },
  mare: { tonica: 55, compasso: 8.8, ciclos: [[m(0), M(3), M(-4), M(-2)], [M(-4), M(3), m(5), m(0)], [M(3), m(-5), M(-4), M(-2)]] },
};

function sorteador(semente: string) {
  let s = 2166136261;
  for (const c of semente) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const hz = (nota: number) => 440 * 2 ** ((nota - 69) / 12);

/** Notas já tocadas ficam guardadas por instrumento e altura: o resto da música é só somar. */
class Mesa {
  esq: Float32Array;
  dir: Float32Array;
  sala: Float32Array;
  /** Volume do trecho que está sendo tocado. */
  forca = 1;
  private guardadas = new Map<string, Float32Array>();
  constructor(readonly n: number, readonly sorte: () => number) {
    this.esq = new Float32Array(n);
    this.dir = new Float32Array(n);
    this.sala = new Float32Array(n);
  }
  somar(som: Float32Array, quando: number, volume: number, lado = 0, sala = 0.35) {
    const forca = volume * this.forca;
    const ini = Math.max(0, Math.round(quando * TAXA));
    const e = forca * Math.cos(((lado + 1) * Math.PI) / 4);
    const d = forca * Math.sin(((lado + 1) * Math.PI) / 4);
    const fim = Math.min(this.n, ini + som.length);
    for (let i = ini, k = 0; i < fim; i++, k++) {
      this.esq[i] += som[k] * e;
      this.dir[i] += som[k] * d;
      this.sala[i] += som[k] * forca * sala;
    }
  }
  private nota(chave: string, criar: () => Float32Array) {
    let s = this.guardadas.get(chave);
    if (!s) this.guardadas.set(chave, (s = criar()));
    return s;
  }
  private parciais(nota: number, dur: number, lista: [mult: number, forca: number, queda: number][], ataque = 0.004) {
    const f = hz(nota);
    const s = new Float32Array(Math.round(dur * TAXA));
    for (const [mult, forca, queda] of lista) {
      const w = (2 * Math.PI * f * mult) / TAXA;
      if (f * mult > 9000) continue;
      for (let i = 0; i < s.length; i++) s[i] += forca * Math.exp((-queda * i) / TAXA) * Math.sin(w * i);
    }
    suavizar(s, ataque, 0.3);
    return s;
  }
  piano(nota: number) {
    return this.nota(`p${nota}`, () => this.parciais(nota, 5, [[1, 0.6, 0.9], [2.001, 0.3, 1.4], [3.004, 0.14, 2], [4.01, 0.08, 2.8], [5.02, 0.04, 4], [1.003, 0.25, 1.1]], 0.006));
  }
  caixinha(nota: number) {
    return this.nota(`c${nota}`, () => this.parciais(nota, 3, [[1, 0.6, 2], [3.01, 0.22, 4], [6.2, 0.1, 9]], 0.002));
  }
  /** Corda dedilhada (Karplus-Strong): viola com brilho alto, harpa com brilho baixo. */
  corda(nota: number, brilho: number, dur: number) {
    return this.nota(`k${nota}|${brilho}`, () => {
      // Atraso inteiro + meia amostra da média + fração afinada por um filtro passa-tudo.
      const atraso = TAXA / hz(nota) - 0.5;
      const p = Math.floor(atraso - 0.1);
      const c = (1 - (atraso - p)) / (1 + (atraso - p));
      const perda = 0.5 * 10 ** (-3 / (hz(nota) * dur * 1.8));
      const linha = new Float32Array(p);
      let antes = 0;
      for (let i = 0; i < p; i++) linha[i] = antes = brilho * (this.sorte() * 2 - 1) + (1 - brilho) * antes;
      const s = new Float32Array(Math.round(dur * TAXA));
      let [x, ultimo, entrou, saiu] = [0, 0, 0, 0];
      for (let i = 0; i < s.length; i++) {
        const v = linha[x];
        s[i] = v;
        const media = perda * (v + ultimo);
        ultimo = v;
        saiu = c * (media - saiu) + entrou;
        entrou = media;
        linha[x] = saiu;
        if (++x === p) x = 0;
      }
      suavizar(s, 0.002, 0.4);
      return s;
    });
  }
  /** Naipe de cordas: três vozes levemente desafinadas, com entrada e saída lentas. */
  naipe(nota: number, dur: number, entrada: number, saida: number, escuro: number) {
    return this.nota(`n${nota}|${dur.toFixed(2)}|${entrada}|${escuro}`, () => {
      const tabela = new Float32Array(2048);
      for (let h = 1; h <= 10; h++) for (let i = 0; i < 2048; i++) tabela[i] += (Math.exp(-escuro * (h - 1)) / h) * Math.sin((2 * Math.PI * h * i) / 2048);
      const s = new Float32Array(Math.round((dur + saida) * TAXA));
      for (const desafino of [-0.0022, 0, 0.0026]) {
        let fase = this.sorte() * 2048;
        const passo = (hz(nota) * (1 + desafino) * 2048) / TAXA;
        for (let i = 0; i < s.length; i++) {
          s[i] += 0.33 * tabela[fase | 0];
          fase += passo * (1 + 0.0012 * Math.sin((2 * Math.PI * 4.6 * i) / TAXA));
          if (fase >= 2048) fase -= 2048;
        }
      }
      suavizar(s, entrada, saida);
      return s;
    });
  }
  flauta(nota: number, dur: number) {
    return this.nota(`f${nota}|${dur.toFixed(2)}`, () => {
      const s = new Float32Array(Math.round((dur + 0.5) * TAXA));
      let fase = 0;
      let ar = 0;
      for (let i = 0; i < s.length; i++) {
        const t = i / TAXA;
        fase += (2 * Math.PI * hz(nota) * (1 + 0.004 * Math.min(1, t) * Math.sin(2 * Math.PI * 4.8 * t))) / TAXA;
        ar += 0.12 * (this.sorte() * 2 - 1 - ar);
        s[i] = 0.55 * Math.sin(fase) + 0.12 * Math.sin(2 * fase) + 0.05 * Math.sin(3 * fase) + 0.1 * ar;
      }
      suavizar(s, 0.14, 0.5);
      return s;
    });
  }
  tambor() {
    return this.nota("tambor", () => {
      const s = new Float32Array(Math.round(1.6 * TAXA));
      let fase = 0;
      for (let i = 0; i < s.length; i++) {
        const t = i / TAXA;
        fase += (2 * Math.PI * (62 + 55 * Math.exp(-22 * t))) / TAXA;
        s[i] = Math.exp(-3.6 * t) * (Math.sin(fase) + 0.35 * Math.sin(2.3 * fase) * Math.exp(-9 * t));
      }
      suavizar(s, 0.003, 0.2);
      return s;
    });
  }
}

function suavizar(s: Float32Array, entrada: number, saida: number) {
  const e = Math.min(s.length, Math.round(entrada * TAXA));
  const f = Math.min(s.length, Math.round(saida * TAXA));
  for (let i = 0; i < e; i++) s[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / e);
  for (let i = 0; i < f; i++) s[s.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / f);
}

/** Reverberação simples (ecos realimentados + difusão), com tempos diferentes em cada lado. */
function reverberar(entrada: Float32Array, saida: Float32Array, abre: number) {
  const linhas = [1557, 1617, 1491, 1422, 1277, 1356].map((x) => ({ b: new Float32Array(x + abre), i: 0, g: 0 }));
  const difusas = [225, 556, 441].map((x) => ({ b: new Float32Array(x + abre), i: 0 }));
  for (let n = 0; n < entrada.length; n++) {
    let y = 0;
    for (const l of linhas) {
      const v = l.b[l.i];
      l.g = v * 0.7 + l.g * 0.3;
      l.b[l.i] = entrada[n] * 0.12 + l.g * 0.87;
      if (++l.i === l.b.length) l.i = 0;
      y += v;
    }
    for (const d of difusas) {
      const v = d.b[d.i];
      d.b[d.i] = y + v * 0.5;
      if (++d.i === d.b.length) d.i = 0;
      y = v - y * 0.5;
    }
    saida[n] += y;
  }
}

/** Um compasso (um acorde) do clima. `cheio` vai de 0 (só o fundo) a 3 (todos os instrumentos). */
function compasso(z: Mesa, clima: Clima, ac: Acorde, t: number, dur: number, base: number, cheio: number, desenho: number) {
  const s = z.sorte;
  const solto = () => (s() - 0.5) * 0.03;
  const [r, tq, q] = ac.map((x) => base + x);
  const pad = (notas: number[], forca: number, escuro: number, entrada = 1.6) => notas.forEach((x, i) => z.somar(z.naipe(x, dur, entrada, 2.4, escuro), t, forca, [-0.5, 0.5, 0, 0.3][i % 4], 0.5));
  const ordem = [[0, 1, 2, 3, 2, 1], [0, 2, 1, 3, 1, 2], [3, 2, 1, 0, 1, 2]][desenho % 3];
  const escada = [r, tq, q, r + 12];
  if (clima === "arquivo") {
    pad([r - 12, r, q], 0.1, 0.9);
    z.somar(z.piano(r - 12), t + solto(), 0.4, -0.2);
    if (cheio >= 1) [q, r + 12, tq + 12].forEach((x, i) => z.somar(z.piano(x), t + dur * [0.25, 0.5, 0.75][i] + solto(), 0.26 + s() * 0.08, 0.25));
    if (cheio >= 2) z.somar(z.piano([q + 12, r + 24, tq + 12][desenho % 3]), t + dur * 0.625 + solto(), 0.2, 0.4, 0.6);
    if (cheio >= 3) z.somar(z.piano(tq), t + dur * 0.125 + solto(), 0.24, 0);
  } else if (clima === "caixinha") {
    pad([r - 12, tq, q], 0.11, 1.1);
    const passo = dur / 8;
    for (let k = 0; k < 8; k++) if (cheio >= 2 || (cheio === 1 && k % 2 === 0)) z.somar(z.caixinha(escada[ordem[k % 6]] + 12), t + k * passo + solto(), 0.2 + (k === 0 ? 0.1 : 0) + s() * 0.05, k % 2 ? 0.4 : -0.4, 0.6);
    if (cheio >= 3) z.somar(z.piano(r - 12), t, 0.3, 0);
  } else if (clima === "selva") {
    pad([r - 12, r, q], 0.12, 1.3, 2.4);
    if (cheio >= 1) [0, 0.375, 0.5].forEach((p, i) => z.somar(z.tambor(), t + p * dur + solto(), [0.5, 0.24, 0.36][i], 0.1, 0.5));
    if (cheio >= 2) {
      const frase = [[r + 24, q + 12, tq + 12], [q + 12, r + 24, q + 12], [tq + 24, r + 24, q + 12]][desenho % 3];
      frase.forEach((x, i) => z.somar(z.flauta(x, dur * [0.3, 0.2, 0.3][i]), t + dur * [0.1, 0.42, 0.62][i] + solto(), 0.17, -0.3, 0.8));
    }
    if (cheio >= 3) [0.75, 0.875].forEach((p) => z.somar(z.tambor(), t + p * dur, 0.2, 0.3, 0.5));
  } else if (clima === "cordas") {
    pad([r - 12, r, tq, q], 0.12, 0.6, 1.2);
    const passo = dur / 8;
    if (cheio >= 1) for (let k = 0; k < 8; k++) if (cheio >= 2 || k % 4 !== 3) z.somar(z.naipe([r, r, q, r, tq, r, q, r][k], 0.12, 0.02, 0.35, 0.45), t + k * passo + solto(), (k % 4 === 0 ? 0.3 : 0.2) + s() * 0.03, k % 2 ? 0.35 : -0.35, 0.45);
    if (cheio >= 3) z.somar(z.naipe([q + 12, r + 24, tq + 12][desenho % 3], dur * 0.8, 1.2, 1.6, 0.7), t + dur * 0.1, 0.1, 0.4, 0.7);
  } else if (clima === "viola") {
    pad([r - 12, q], 0.07, 1.2);
    const passo = dur / 8;
    z.somar(z.corda(r - 12, 0.5, 4), t + solto(), 0.5, -0.15);
    for (let k = 1; k < 8; k++) if (cheio >= 2 || (cheio === 1 && k % 2 === 0)) {
      const x = escada[ordem[k % 6]] + (k === 6 && desenho % 2 ? 12 : 0);
      z.somar(z.corda(x, 0.75, 3), t + k * passo + solto(), 0.3 + s() * 0.1, 0.2);
      if (cheio >= 3 && k % 4 === 0) z.somar(z.corda(x + 12, 0.75, 3), t + k * passo + 0.012, 0.2, 0.35);
    }
  } else {
    pad([r - 12, tq, q], 0.09, 1.2, 2.6);
    const sobe = [r, q, r + 12, tq + 12, q + 12, r + 24];
    const notas = desenho % 2 ? [...sobe].reverse() : sobe;
    if (cheio >= 1) notas.slice(0, cheio >= 2 ? 6 : 4).forEach((x, i) => z.somar(z.corda(x, 0.28, 4), t + i * dur * 0.085 + solto(), 0.5, -0.5 + i * 0.2, 0.6));
    if (cheio >= 3) z.somar(z.corda(tq + 24, 0.28, 4), t + dur * 0.68, 0.36, 0.5, 0.7);
  }
}

/** Como cada emoção toca: andamento, acordes próprios (senão os do clima) e quanto dos instrumentos entra, compasso a compasso. */
const JEITOS: Record<Emocao, { ritmo: number; ciclo?: Acorde[]; cheio: number[]; forca: number }> = {
  calmo: { ritmo: 1, cheio: [1, 1, 2, 1, 2, 2, 1, 0], forca: 0.9 },
  suspense: { ritmo: 1.15, ciclo: [m(0), M(1), m(0), [-1, 2, 5]], cheio: [0, 1, 0, 1], forca: 0.8 },
  acao: { ritmo: 0.55, ciclo: [m(0), m(0), M(-4), M(-2)], cheio: [2, 3, 3, 3], forca: 1.1 },
  drama: { ritmo: 1.1, ciclo: [m(0), M(-4), m(5), M(-5)], cheio: [1, 2, 2, 1], forca: 1 },
  revelacao: { ritmo: 0.9, ciclo: [M(-4), M(-2), M(3), M(3)], cheio: [2, 3, 3, 3], forca: 1.1 },
};

/** O que a emoção soma aos instrumentos do clima. */
function camada(z: Mesa, emocao: Emocao, ac: Acorde, t: number, dur: number, base: number, k: number) {
  const [r, tq, q] = ac.map((x) => base + x);
  const agudo = (nota: number) => { while (nota < 69) nota += 12; while (nota > 81) nota -= 12; return nota; };
  if (emocao === "suspense") {
    // Coração batendo ao longe, grave parado e uma nota aguda que incomoda.
    for (let x = 0; x < dur - 0.8; x += 2.2) { z.somar(z.tambor(), t + x, 0.3, 0, 0.4); z.somar(z.tambor(), t + x + 0.34, 0.17, 0, 0.4); }
    z.somar(z.naipe(base - 12, dur, 1.2, 2, 0.8), t, 0.14, 0, 0.4);
    if (k % 2) z.somar(z.naipe(agudo(base + 1), dur * 0.8, 2.5, 2.5, 1.6), t, 0.035, 0.5, 0.9);
  } else if (emocao === "acao") {
    const passo = dur / 8;
    for (let x = 0; x < 8; x++) z.somar(z.naipe([r, r, q, r, r, tq, r, q][x] - (r > 57 ? 12 : 0), 0.09, 0.012, 0.22, 0.35), t + x * passo, x % 4 ? 0.24 : 0.36, x % 2 ? 0.3 : -0.3, 0.3);
    [0, 3, 4, 6].forEach((x, i) => z.somar(z.tambor(), t + x * passo, [0.55, 0.25, 0.42, 0.3][i], i % 2 ? 0.2 : -0.1, 0.3));
  } else if (emocao === "drama") {
    [r, tq, q].forEach((x, i) => z.somar(z.naipe(x + 12, dur, 1.8, 2.4, 0.8), t, 0.07, [-0.5, 0, 0.5][i], 0.7));
    const [x, y] = [[agudo(q), agudo(tq)], [agudo(tq), agudo(r)]][k % 2];
    z.somar(z.naipe(x, dur * 0.45, 0.7, 1, 0.7), t + 0.2, 0.09, 0.25, 0.8);
    z.somar(z.naipe(y, dur * 0.4, 0.7, 1.2, 0.7), t + dur * 0.52, 0.09, 0.25, 0.8);
  } else if (emocao === "revelacao") {
    [r - 12, r, tq, q].forEach((x, i) => z.somar(z.naipe(x + 12, dur, 0.8, 2, 0.5), t, 0.08, [0, -0.5, 0.5, 0.2][i], 0.7));
    [r, tq, q, r + 12].forEach((x, i) => z.somar(z.piano(x + 12), t + i * dur * 0.125, 0.16, -0.3 + i * 0.2, 0.6));
    if (k % 2 === 0) z.somar(z.tambor(), t, 0.4, 0, 0.6);
  }
}

/** Sopro que cresce antes de um trecho forte e avisa a virada. */
function subida(z: Mesa, ate: number) {
  const n = Math.round(1.8 * TAXA);
  const s = new Float32Array(n);
  let [a, b] = [0, 0];
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const v = z.sorte() * 2 - 1;
    a += (0.02 + 0.16 * x) * (v - a);
    b += 0.02 * (a - b);
    s[i] = (a - b) * x * x;
  }
  suavizar(s, 0.05, 0.06);
  z.somar(s, ate - 1.8, 0.5, 0, 0.5);
}

export type PedidoTrilha = {
  clima: Clima;
  semente: string;
  /** Fim da última fala, em segundos. */
  fala: number;
  /** Segundos só de música depois da fala. */
  final: number;
  /** Onde a música muda, em segundos, e a emoção dali em diante. */
  trechos: { ini: number; emocao: Emocao }[];
};

export async function comporTrilha(p: PedidoTrilha, destino: string) {
  const { tonica, compasso: T, ciclos } = RECEITAS[p.clima];
  const sorte = sorteador(p.semente + p.clima);
  const total = p.fala + p.final + 1;
  const z = new Mesa(Math.ceil(total * TAXA), sorte);
  // Trecho de menos de 6 s se junta ao anterior: música que troca a cada frase cansa.
  // Trecho de menos de 6 s se junta ao anterior: música que troca a cada frase cansa.
  const trechos = juntarCurtos(p.trechos, p.fala);
  const giro = Math.floor(sorte() * ciclos.length);
  trechos.forEach(({ ini, emocao }, n) => {
    const fim = trechos[n + 1]?.ini ?? p.fala;
    const jeito = JEITOS[emocao];
    const ultimo = n === trechos.length - 1;
    const base = tonica + (ultimo || n === 0 ? 0 : [0, 0, -2, 3][n % 4]);
    const ciclo = jeito.ciclo ?? ciclos[(giro + n) % ciclos.length];
    const vezes = Math.max(1, Math.round((fim - ini) / (T * jeito.ritmo)));
    const dur = (fim - ini) / vezes;
    if (n > 0 && (emocao === "acao" || emocao === "revelacao")) {
      subida(z, ini);
      z.somar(z.tambor(), ini, 0.6, 0, 0.7);
    }
    for (let k = 0; k < vezes; k++) {
      // Trecho longo respira e cresce: a mesma intensidade por minutos vira papel de parede.
      const cheio = n === 0 && k === 0 ? 0 : jeito.cheio[k % jeito.cheio.length];
      z.forca = jeito.forca * (0.85 + 0.15 * Math.min(1, k / 3));
      compasso(z, p.clima, ciclo[k % ciclo.length], ini + k * dur, dur, base, cheio, n + Math.floor(k / 4));
      camada(z, emocao, ciclo[k % ciclo.length], ini + k * dur, dur, base, k);
    }
  });
  z.forca = 1;
  if (p.final > 0) {
    // Final: resolve na tônica e deixa soar.
    compasso(z, p.clima, m(0), p.fala, p.final, tonica, 3, 0);
  }
  if (p.clima === "mare") {
    let g = 0;
    for (let i = 0; i < z.n; i++) {
      const t = i / TAXA;
      g += 0.06 * (sorte() * 2 - 1 - g);
      const onda = 0.12 * Math.max(0, Math.sin((2 * Math.PI * t) / 11)) ** 2 + 0.02;
      z.esq[i] += g * onda;
      z.dir[i] += g * onda * 0.85;
    }
  }
  reverberar(z.sala, z.esq, 0);
  reverberar(z.sala, z.dir, 23);
  let pico = 0;
  for (let i = 0; i < z.n; i++) pico = Math.max(pico, Math.abs(z.esq[i]), Math.abs(z.dir[i]));
  const ganho = 0.8 / (pico || 1);
  const pcm = Buffer.alloc(z.n * 4);
  for (let i = 0; i < z.n; i++) {
    pcm.writeInt16LE(Math.round(z.esq[i] * ganho * 32767), i * 4);
    pcm.writeInt16LE(Math.round(z.dir[i] * ganho * 32767), i * 4 + 2);
  }
  const bruto = path.resolve(`${destino}.pcm`);
  await fs.writeFile(bruto, pcm);
  // Volume final e corte dos graves que celular não toca.
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-f", "s16le", "-ar", String(TAXA), "-ac", "2", "-i", bruto, "-af", "highpass=f=55,lowpass=f=9000,loudnorm=I=-16:TP=-2:LRA=11", "-ar", String(TAXA), "-b:a", "160k", path.resolve(destino)]);
  await fs.rm(bruto, { force: true });
}

/** Clima do vídeo: fora os usados pelos vizinhos de estreia, o menos usado no canal; o título desempata. */
export function escolherClima(titulo: string, vizinhos: string[], usados: string[]): Clima {
  const livres = NOMES_CLIMAS.filter((c) => !vizinhos.includes(c));
  const vezes = (c: string) => usados.filter((u) => u === c).length;
  const s = sorteador(titulo);
  return (livres.length ? livres : NOMES_CLIMAS).map((c) => ({ c, n: vezes(c), d: s() })).sort((a, b) => a.n - b.n || a.d - b.d)[0].c;
}

/** Trecho com menos de 6 s não muda a música: continua a do anterior (no começo, vale a do seguinte). */
export function juntarCurtos(trechos: PedidoTrilha["trechos"], fala: number): PedidoTrilha["trechos"] {
  const longos = trechos.filter((x, i) => (trechos[i + 1]?.ini ?? fala) - x.ini >= 6);
  if (!longos.length) return [{ ini: 0, emocao: trechos[0]?.emocao ?? "calmo" }];
  return longos.map((x, i) => (i ? x : { ...x, ini: 0 }));
}

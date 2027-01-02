import type { Template } from "./template";

/** Diferença (ms) entre o horário local do fuso e UTC num instante. */
function deslocamento(fuso: string, instante: Date) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(instante)
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute, +partes.second);
  return local - Math.floor(instante.getTime() / 1000) * 1000;
}

/** Instante UTC de "dia local às HH:MM" no fuso. */
export function noFuso(fuso: string, ano: number, mes: number, dia: number, hh: number, mm: number) {
  const chute = new Date(Date.UTC(ano, mes, dia, hh, mm));
  return new Date(chute.getTime() - deslocamento(fuso, chute));
}

/**
 * Próximo horário livre de publicação: no horário do template, respeitando um intervalo mínimo de
 * agenda.intervalo_dias dias entre vídeos do canal. Se o horário escolhido está a menos de 1 hora, devolve null
 * (publicar agora).
 */
export function proximoHorario(agenda: Template["agenda"], ocupados: Date[], agora = new Date()): Date | null {
  const intervaloDias = agenda.intervalo_dias;
  const ultimo = ocupados.filter((d) => d > new Date(agora.getTime() - 7 * 864e5)).sort((a, b) => b.getTime() - a.getTime())[0];
  const minimo = ultimo ? new Date(Date.parse(`${diaLocal(agenda.fuso, ultimo)}T00:00:00Z`) + intervaloDias * 864e5).toISOString().slice(0, 10) : "";

  const hoje = new Date(agora.getTime() + deslocamento(agenda.fuso, agora));
  for (let d = 0; d < 60; d++) {
    const meioDia = noFuso(agenda.fuso, hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate() + d, 12, 0);
    const dia = diaLocal(agenda.fuso, meioDia);
    const c = horarioDoDia(agenda, dia);
    if (c > agora && dia >= minimo) return c.getTime() - agora.getTime() < 3600e3 ? null : c;
  }
  return null;
}

/**
 * Horários dos Shorts num dia: primeiro o de pico daquele dia da semana, depois os do template.
 */
export type HorariosDoDia = (diaSemana: number) => string[];
export function horariosDosShorts(t: Pick<Template, "agenda" | "shorts">): HorariosDoDia {
  return (d) => [...new Set([t.agenda.horarios_semana[d], ...t.shorts.horarios])];
}

/**
 * Horário de um Short: `dias` depois da data local de `base`, no primeiro horário da lista que ainda está livre naquele dia
 * (`ocupados` são os Shorts já agendados do canal). Com todos ocupados, repete o que tiver menos Shorts. Nunca no passado.
 */
export function horarioDoShort(fuso: string, base: Date, dias: number, horarios: HorariosDoDia, ocupados: Date[] = [], agora = new Date()): Date | null {
  const local = new Date(base.getTime() + deslocamento(fuso, base));
  const diaSemana = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dias)).getUTCDay();
  const opcoes = horarios(diaSemana)
    .map((h) => {
      const [hh, mm] = h.split(":").map(Number);
      const c = noFuso(fuso, local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dias, hh, mm);
      return { c, usos: ocupados.filter((o) => Math.abs(o.getTime() - c.getTime()) < 60_000).length };
    })
    .filter((x) => x.c.getTime() - agora.getTime() >= 3600e3);
  // sort é estável: no empate vale a ordem de preferência.
  return opcoes.sort((a, b) => a.usos - b.usos)[0]?.c ?? null;
}

/**
 * Quando cada Short sai em relação ao vídeo longo (Jean, 24/12 e 2/1): o animado sai 1 hora depois do vídeo (dias = 0); os outros,
 * um por dia a partir do dia seguinte. O animado vem primeiro na lista: se o limite de envios cortar a leva, ele já subiu.
 */
export function ordemDosShorts<T extends { animado?: boolean }>(shorts: T[]): { short: T; dias: number }[] {
  const estreia = shorts.find((s) => s.animado);
  const outros = shorts.filter((s) => s !== estreia);
  return [...(estreia ? [{ short: estreia, dias: 0 }] : []), ...outros.map((short, i) => ({ short, dias: i + 1 }))];
}

/**
 * Um Short por dia no canal (Jean, 29/12): os dias (contados da estreia `base`) em que os outros Shorts do vídeo podem sair.
 * Valem os dias entre esta estreia e a próxima que ainda não têm Short; no dia da próxima estreia sai o animado dela.
 * Short sem dia livre não sobe: fica guardado no app.
 */
export function diasDosShorts(fuso: string, base: Date, proxima: Date | null, horarios: HorariosDoDia, ocupados: Date[], agora = new Date()): number[] {
  const dia = (d: Date) => Date.parse(diaLocal(fuso, d)) / DIA;
  const usados = new Set(ocupados.map(dia));
  const fim = proxima ? dia(proxima) - dia(base) : 31;
  return Array.from({ length: Math.max(0, fim - 1) }, (_, i) => i + 1).filter((d) => !usados.has(dia(base) + d) && horarioDoShort(fuso, base, d, horarios, ocupados, agora));
}

/** Data local "AAAA-MM-DD" de um instante no fuso. */
export function diaLocal(fuso: string, instante: Date) {
  const d = new Date(instante.getTime() + deslocamento(fuso, instante));
  return d.toISOString().slice(0, 10);
}

/** Instante UTC da publicação num dia local "AAAA-MM-DD", no horário da agenda para aquele dia da semana. */
export function horarioDoDia(agenda: Template["agenda"], dia: string) {
  const [a, m, d] = dia.split("-").map(Number);
  const [hh, mm] = agenda.horarios_semana[new Date(Date.UTC(a, m - 1, d)).getUTCDay()].split(":").map(Number);
  return noFuso(agenda.fuso, a, m - 1, d, hh, mm);
}

/** Quando o envio ao YouTube deve acontecer: sempre às 12h da véspera, seja qual for a hora da estreia (nunca no passado). */
export function momentoDoEnvio(estreia: Date, agora = new Date(), fuso = "America/Sao_Paulo") {
  const [a, m, d] = diaLocal(fuso, estreia).split("-").map(Number);
  const t = noFuso(fuso, a, m - 1, d - 1, 12, 0).getTime();
  return new Date(Math.max(t, agora.getTime()));
}

const DIA = 24 * 3600_000;
const FOLGA = 5 * 60_000;
/**
 * Quando tentar de novo depois da recusa por limite de envios: o YouTube conta os envios das últimas 24 horas, então a vaga
 * abre 24 h depois de cada leva (envios seguidos, com menos de 15 min entre eles). Sem leva conhecida, tenta em 6 h.
 */
export function proximaVagaDeEnvio(envios: Date[], agora = new Date()): Date {
  const t = envios.map((d) => d.getTime()).filter((x) => x > agora.getTime() - DIA && x <= agora.getTime()).sort((a, b) => a - b);
  const fimDasLevas = t.filter((x, i) => i === t.length - 1 || t[i + 1] - x > 15 * 60_000);
  const vaga = fimDasLevas.map((x) => x + DIA + FOLGA).find((x) => x > agora.getTime() + 60_000);
  return new Date(vaga ?? agora.getTime() + 6 * 3600_000);
}

/** Data combinada para uma pauta que ainda não virou vídeo. Fica no começo do motivo (a tabela de pautas não tem coluna de data). */
export function motivoDaPauta(dia: string | null, motivo: string) {
  return dia ? `[estreia ${dia}] ${motivo}` : motivo;
}
export function diaPlanejado(motivo: string) {
  const m = motivo.match(/^\[estreia (\d{4}-\d{2}-\d{2})\]\s*/);
  return { dia: m?.[1] ?? null, motivo: m ? motivo.slice(m[0].length) : motivo };
}

/** Data histórica ligada ao tema (Jean, 30/12). `dia` é "MM-DD": vale todo ano. */
export type DataEspecial = { dia: string; motivo: string };
/** Até quantos dias à frente uma data especial segura o vídeo; mais longe que isso, ele entra na agenda como os outros. */
export const HORIZONTE_DATA_ESPECIAL = 150;
/** Dias que o app precisa, no mínimo, entre aprovar a pauta e estrear (roteiro, montagem, OK e envio na véspera). */
export const FOLGA_DATA_ESPECIAL = 5;
const MARCA_ESPECIAL = /\[data especial (\d\d)\/(\d\d): ([^\]]*)\]\s*/;

/** Lê a data especial guardada no motivo da pauta (depois da estreia planejada, se houver). */
export function dataEspecial(motivo: string): { especial: DataEspecial | null; motivo: string } {
  const m = motivo.match(MARCA_ESPECIAL);
  return { especial: m ? { dia: `${m[2]}-${m[1]}`, motivo: m[3] } : null, motivo: m ? motivo.replace(m[0], "") : motivo };
}
/** Guarda (ou tira, com null) a data especial no motivo da pauta, sem perder a estreia planejada. */
export function comDataEspecial(motivo: string, especial: DataEspecial | null) {
  const p = diaPlanejado(dataEspecial(motivo).motivo);
  if (!especial || !ocorrencias(especial.dia, "2000-01-01").length) return motivoDaPauta(p.dia, p.motivo);
  const [m, d] = especial.dia.split("-");
  return motivoDaPauta(p.dia, `[data especial ${d}/${m}: ${especial.motivo.replace(/[[\]]/g, "").trim()}] ${p.motivo}`);
}
/** "MM-DD" neste ano e no seguinte, a partir de `desde` ("AAAA-MM-DD"). Vazio se a data não existe. */
function ocorrencias(mmdd: string, desde: string) {
  const ano = Number(desde.slice(0, 4));
  return [ano, ano + 1].map((a) => `${a}-${mmdd}`).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x && x >= desde);
}
/** Próximo dia ("AAAA-MM-DD") da data especial, a partir de `desde` e dentro do horizonte; null se está longe demais. */
export function proximaDataEspecial(mmdd: string, desde: string): string | null {
  const x = ocorrencias(mmdd, desde)[0];
  return x && Date.parse(x) - Date.parse(desde) <= HORIZONTE_DATA_ESPECIAL * DIA ? x : null;
}
/** O dia pedido ou, se já tiver vídeo, o dia livre mais perto (até 2 dias antes ou depois, nunca antes de `desde`). */
export function diaLivrePerto(dia: string, ocupados: Set<string>, desde: string): string | null {
  return [0, -1, 1, -2, 2].map((d) => new Date(Date.parse(dia) + d * DIA).toISOString().slice(0, 10)).find((x) => x >= desde && !ocupados.has(x)) ?? null;
}

/**
 * Trilhas próprias do app, tocadas por instrumentos simulados em código: sem direitos autorais e sem arquivo no repositório.
 * Cada clima tem tom, andamento, acordes e instrumentos diferentes. Dentro do vídeo, a música segue a emoção da história.
 */
export const CLIMAS = {
  arquivo: "piano lento, de documento antigo",
  caixinha: "caixinha de música e cordas suaves",
  selva: "flauta de madeira e tambor distante",
  cordas: "cordas graves em pulso, de suspense",
  viola: "viola dedilhada, de sertão",
  mare: "harpa e som de mar",
} as const;
export type Clima = keyof typeof CLIMAS;
export const NOMES_CLIMAS = Object.keys(CLIMAS) as Clima[];

/** Emoção de cada trecho da história: muda andamento, acordes e intensidade, sem trocar os instrumentos do vídeo. */
export const EMOCOES = {
  calmo: "contexto, apresentação de lugar ou pessoa, explicação tranquila",
  suspense: "mistério, dúvida, ameaça, pergunta no ar, investigação sem resposta",
  acao: "perseguição, viagem difícil, batalha, fuga, corrida contra o tempo, sequência rápida de fatos",
  drama: "morte, perda, injustiça, traição, sofrimento, despedida",
  revelacao: "descoberta, virada, a prova que muda a história, a resposta do mistério",
} as const;
export type Emocao = keyof typeof EMOCOES;
export const NOMES_EMOCOES = Object.keys(EMOCOES) as [Emocao, ...Emocao[]];

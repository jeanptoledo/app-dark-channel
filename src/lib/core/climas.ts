/**
 * Trilhas próprias do app, tocadas por instrumentos simulados em código: sem direitos autorais e sem arquivo no repositório.
 * Cada clima tem tom, andamento, acordes e instrumentos diferentes. Dentro do vídeo, a música muda a cada capítulo.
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

/** O YouTube recusa descrição com mais de 5.000 bytes (acento conta 2). */
const LIMITE = 4950;
const MARCA = "\n\nCréditos das imagens (licenças abertas):\n";
const bytes = (s: string) => Buffer.byteLength(s, "utf8");

/** Junta as obras do mesmo autor e licença numa linha só e tira as que já têm crédito escrito à mão. */
export function blocoCreditos(creditos: string[]): string {
  const linhas: string[] = [];
  const grupos = new Map<string, string[]>();
  const arrumar = (s: string) => s.replaceAll("/File%3A", "/File:").trim();
  const soltos = creditos.map(arrumar).filter(Boolean);
  const partes = soltos.map((c) => c.match(/^(.+, (?:CC|Public|Domínio)[^,]*), (https?:\/\/\S+)$/));
  const aMao = soltos.filter((_, i) => !partes[i]).join("\n").split(/\s+/);
  for (const [i, c] of soltos.entries()) {
    const p = partes[i];
    if (!p) linhas.push(c);
    else if (!aMao.includes(p[2])) grupos.set(p[1], [...new Set([...(grupos.get(p[1]) ?? []), p[2]])]);
  }
  for (const [autor, urls] of grupos) linhas.push(`${autor}: ${urls.join(" ")}`);
  return [...new Set(linhas)].join("\n");
}

/** Põe os créditos no fim da descrição. */
export function comCreditos(descricao: string, creditos: string[]): string {
  const bloco = blocoCreditos(creditos);
  return bloco ? `${descricao}${MARCA}${bloco}` : descricao;
}

/**
 * Faz a descrição caber no limite: tira as últimas fontes (a primeira fica) e, se ainda passar, troca os endereços dos últimos
 * créditos pelo nome do site. Autor e licença são obrigatórios e nunca são cortados.
 */
export function caberDescricao(descricao: string): string {
  let d = descricao;
  while (bytes(d) > LIMITE) {
    const lista = d.match(/(?:^|\n)Fontes:\n((?:- .*\n?)+)/)?.[1].trimEnd().split("\n") ?? [];
    if (lista.length > 1) {
      d = d.replace(`\n${lista[lista.length - 1]}`, () => "");
      continue;
    }
    const i = d.indexOf(MARCA);
    const linhas = i < 0 ? [] : d.slice(i + MARCA.length).split("\n");
    const n = linhas.findLastIndex((l) => /https?:\/\//.test(l));
    if (n < 0) throw new Error(`Descrição com ${bytes(d)} bytes: não cabe no limite do YouTube`);
    linhas[n] = linhas[n].replace(/https?:\/\/([^/\s]+)\S*(?:\s+https?:\/\/\S+)*/, (_, site: string) => (site.endsWith("wikimedia.org") ? "Wikimedia Commons" : site));
    d = d.slice(0, i) + MARCA + linhas.join("\n");
  }
  return d;
}

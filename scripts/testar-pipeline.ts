/**
 * Testa o pipeline inteiro sem gastar nada: roteiro, voz e imagens de mentira, montagem de verdade com FFmpeg.
 * Uso: npm run teste:pipeline        → gera saida/teste/final.mp4 e saida/teste/capa.jpg
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { escreverRoteiro } from "../src/lib/core/etapas";
import { produzirShorts, trocarMusicaDoShort } from "../src/lib/core/shorts";
import { produzirVideo } from "../src/lib/core/producao";
import { lerTemplate, type Template } from "../src/lib/core/template";
import { imagemTeste } from "../src/lib/provedores/imagem";
import { llmTeste } from "../src/lib/provedores/llm";
import { vozTeste } from "../src/lib/provedores/voz";

const base = lerTemplate("templates/historia-misterios.yaml");
const t: Template = {
  ...base,
  formato: { ...base.formato, duracao_minutos: 0.5 },
  voz: { ...base.voz, provedor: "teste" },
  visual: { ...base.visual, provedor: "teste" },
};

const material = {
  fontes: [{ titulo: "Wikipedia: Colônia de Roanoke", url: "https://pt.wikipedia.org/wiki/Col%C3%B4nia_de_Roanoke" }],
  texto: "### Colônia de Roanoke\nEm 1587, cerca de 115 colonos ingleses chegaram à ilha de Roanoke. Em 1590 a colônia estava vazia; a palavra CROATOAN estava gravada num poste.",
};

let avaliacoes = 0;
let planos = 0;
const llm = llmTeste((pedido) => {
  const s = pedido.sistema + (pedido.prefixo ?? []).join("") + pedido.prompt;
  if (s.includes("Planeje o ESQUELETO")) {
    return { promessa: "Para onde foram?", gancho: "Ilha vazia", personagem: "John White", capitulos: [{ titulo: "A chegada", pergunta: "Quem ficou?", fatos: ["1587"], virada: "Ninguém" }], final: "Croatoan", duracao_minutos: 1, motivo_duracao: "pouco material" };
  }
  if (s.includes("Avalie o PLANO de um vídeo")) {
    planos++;
    return { notas: { gancho: planos === 1 ? 6 : 9, ordem: 8, final: 8, fatos: 9 }, melhorias: planos === 1 ? ["Abrir com o poste"] : [], aprovado: planos > 1, resumo: "ok" };
  }
  if (s.includes("Você conduz o COMITÊ EDITORIAL")) {
    avaliacoes++;
    const nota = avaliacoes === 1 ? 6 : 9;
    return { membros: [{ membro: "Roteirista de retenção", nota, pontos_fortes: "Bom gancho.", melhorias: nota < 8 ? ["[1] Abrir com a palavra no poste."] : [] }], nota_geral: nota, resumo: `Nota ${nota}.`, pode_atingir_meta: true, limite: "", pesquisar_mais: [] };
  }
  if (s.includes("Você é o diretor de arte")) {
    return {
      direcao: { paleta: ["#1B2A1F", "#4F6B3A", "#C9A45C", "#E8DCC0"], tom: "frio", luz: "névoa", textura: "óleo", estilo_ingles: "misty cold greens, oil on canvas", justificativa: "ilha enevoada" },
      cenas: [0, 1, 2, 3].map((i) => ({ busca: i === 1 ? "Roanoke Island 1590" : "", imagem: `painted scene ${i}` })),
      animacoes: [{ cena: 3, cenas_seguidas: 2, tipo: "mapa", titulo: "Roanoke, 1587-1590", pontos: [{ nome: "Plymouth", lat: 50.37, lon: -4.14, ano: "1587" }, { nome: "Roanoke", lat: 35.9, lon: -75.7, ano: "1590" }], eventos: [], trecho: "", destaque: "", fonte: "" }, { cena: 2, cenas_seguidas: 1, tipo: "ficha", titulo: "John White", destaque: "governador da colônia, 1587", pontos: [], eventos: [], trecho: "", fonte: "" }],
    };
  }
  if (s.includes("UM Short vertical animado")) {
    return { ideia: "teste", html: `<!doctype html><html><head></head><body style="margin:0;background:#0F2219;color:#E9DFC7;font:80px 'DejaVu Sans'"><div id="a" style="position:absolute;top:700px">0</div><script>window.quadro=function(t){var a=document.getElementById("a");a.style.left=(80+t*20)+"px";a.textContent=t.toFixed(1)}</script></body></html>` };
  }
  if (s.includes("YouTube Shorts verticais")) {
    return { shorts: [{ cena_inicio: 1, cena_fim: 4, gancho: "Uma colônia inteira sumiu", titulo: "A colônia que desapareceu em 1590", descricao: "O mistério de Roanoke." }] };
  }
  if (s.includes("Você faz a REVISÃO FINAL")) {
    return {
      correcoes: [
        { cena: 3, trecho: "Três anos antes", correcao: "Só três anos antes", ano: "", motivo: "teste", prova: "Em 1587" },
        { cena: 2, trecho: "trecho que não existe", correcao: "x", ano: "", motivo: "teste", prova: "" },
      ],
      duvidas: [],
      resumo: "Uma correção.",
    };
  }
  if (s.includes("checador")) return { aprovado: true, problemas: [], resumo: "Sem problemas." };
  if (s.includes("metadados")) {
    return {
      titulo: "A colônia que sumiu sem deixar rastro",
      descricao: "Em 1590, uma colônia inteira tinha desaparecido.\n\n0:00 O desembarque\n0:10 A palavra no poste",
      tags: ["roanoke", "colônia perdida"],
      texto_capa: "Sumiram todos",
      prompt_capa: "abandoned colonial village in a misty forest",
    };
  }
  return {
    titulo: "O mistério de Roanoke",
    cenas: [
      { narracao: "Neste vídeo vamos contar a história de Roanoke, com os seguintes capítulos: um, A chegada; dois, A pista. Estão prontos?", imagem: "ship near a misty island, 16th century" },
      { narracao: "Agosto de 1590. Um navio inglês ancora diante da ilha de Roanoke.", imagem: "ship near a misty island, 16th century", capitulo: "A chegada", ano: "1590" },
      { narracao: "Três anos antes, cerca de cento e quinze colonos tinham ficado ali. Agora, não havia ninguém.", imagem: "empty wooden fort in a forest", capitulo: "A chegada", ano: "1587" },
      { narracao: "Só uma pista restava: a palavra Croatoan, gravada num poste de madeira.", imagem: "carved word on a wooden post, close-up", capitulo: "A pista" },
    ],
    fontes: material.fontes,
  };
});

const pasta = path.resolve("saida/teste");
await fs.rm(pasta, { recursive: true, force: true });
const ideia = { titulo: "Roanoke", pergunta_central: "Para onde foram os colonos?", resumo: "Colônia inglesa desaparecida em 1590." };
const { roteiro, checagem } = await escreverRoteiro(t, llm, ideia, material);
console.log(`Roteiro: ${roteiro.cenas.length} cenas, checagem: ${checagem?.resumo}`);
const comite = checagem?.comite;
if (!comite || comite.ciclos.map((c) => c.nota).join(",") !== "6,9" || !comite.aprovado || comite.imagens !== 1 || roteiro.cenas[1].busca !== "Roanoke Island 1590") {
  throw new Error(`Comitê não funcionou como esperado: ${JSON.stringify(comite)}`);
}
const rf = checagem?.revisao_final;
if (!rf || rf.conferencias !== 2 || rf.correcoes.map((c) => c.aplicada).join(",") !== "true,false,true,false" || comite?.esqueleto?.versoes.length !== 2 || !roteiro.cenas[2].narracao.startsWith("Só três anos antes")) throw new Error(`Revisão final não funcionou: ${JSON.stringify(rf)}`);
console.log(`Comitê: notas ${comite.ciclos.map((c) => c.nota).join(" → ")}, ${comite.imagens} imagem real recomendada`);
const r = await produzirVideo(t, roteiro, { llm, voz: vozTeste(), imagem: imagemTeste() }, pasta, (m) => console.log(`- ${m}`));
console.log(`OK: ${r.video} (${r.duracaoTotal.toFixed(1)} s) e ${r.capa}`);
// A limpeza da pasta tira os vídeos das animações: a remontagem reaproveita as cenas e, sem elas, redesenha com a mesma assinatura.
const chaveDoFinal = await fs.readFile(`${r.video}.chave`, "utf8");
for (const sem of [/^animacao-\d+\.mp4$/, /^(animacao-\d+\.mp4|clipe-\d+\..*|final\.mp4.*)$/]) {
  for (const f of await fs.readdir(pasta)) if (sem.test(f)) await fs.rm(path.join(pasta, f));
  const de_novo = await produzirVideo(t, roteiro, { llm, voz: vozTeste(), imagem: imagemTeste() }, pasta, () => {}, { pedirNovas: false });
  if ((await fs.readFile(`${r.video}.chave`, "utf8")) !== chaveDoFinal) throw new Error("Remontagem depois da limpeza saiu com outra assinatura");
  if (sem.test("final.mp4") ? de_novo.finalIgual : !de_novo.finalIgual) throw new Error("Remontagem depois da limpeza não reaproveitou o que devia");
}
console.log("Remontagem depois da limpeza: mesma assinatura");
console.log(`Título: ${r.metadados.titulo}`);

const sh = await produzirShorts(t, llm, roteiro, pasta, (m) => console.log(`- ${m}`));
if (!sh.shorts[0]?.animado) console.warn("AVISO: Short não saiu animado (sem navegador?)");
if (sh.shorts.length !== 1) throw new Error("Short não foi gerado");
// Mesmo Short com a abertura: a frase gravada só para ele entra antes do trecho e aumenta a duração.
const comAbertura = await produzirShorts(t, llm, roteiro, pasta, () => {}, [{ ...sh.shorts[0], animado: undefined, abertura: { frase: "Ninguém sabe ao certo o que houve ali.", imagem: "uma vila vazia" } }], vozTeste());
if (!(comAbertura.shorts[0]?.segundos > sh.shorts[0].segundos)) throw new Error("A abertura do Short não entrou");
console.log(`Short com abertura: ${comAbertura.shorts[0].segundos} s (antes ${sh.shorts[0].segundos} s)`);
console.log(`Short: ${sh.arquivos[0]} (${sh.shorts[0].segundos} s, cenas ${sh.shorts[0].cenas.join("-")})`);
// Trocar só a música de um Short pronto: a imagem não muda e o som é outro.
{
  const novo = path.join(pasta, "short-musica.mp4");
  await trocarMusicaDoShort({ ...t, visual: { ...t.visual, trilha: t.visual.trilha === "antiga" ? "mare" : "antiga" } }, roteiro, pasta, comAbertura.shorts[0], comAbertura.arquivos[0], novo);
  const faixa = (arq: string, x: string) => execFileSync("ffmpeg", ["-v", "error", "-i", arq, "-map", `0:${x}`, "-c", "copy", "-f", "md5", "-"]).toString();
  if (faixa(novo, "v") !== faixa(comAbertura.arquivos[0], "v")) throw new Error("A imagem do Short mudou na troca de música");
  if (faixa(novo, "a") === faixa(comAbertura.arquivos[0], "a")) throw new Error("O som do Short não mudou");
  console.log("Troca de música do Short: imagem igual, som novo");
}

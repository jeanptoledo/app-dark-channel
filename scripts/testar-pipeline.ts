/**
 * Testa o pipeline inteiro sem gastar nada: roteiro, voz e imagens de mentira, montagem de verdade com FFmpeg.
 * Uso: npm run teste:pipeline        → gera saida/teste/final.mp4 e saida/teste/capa.jpg
 */
import fs from "node:fs/promises";
import path from "node:path";
import { escreverRoteiro } from "../src/lib/core/etapas";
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

const llm = llmTeste((pedido) => {
  const s = pedido.sistema + pedido.prompt;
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
const r = await produzirVideo(t, roteiro, { llm, voz: vozTeste(), imagem: imagemTeste() }, pasta, (m) => console.log(`- ${m}`));
console.log(`OK: ${r.video} (${r.duracaoTotal.toFixed(1)} s) e ${r.capa}`);
console.log(`Título: ${r.metadados.titulo}`);

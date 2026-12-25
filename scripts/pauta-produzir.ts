/**
 * Começa a produção de UMA pauta cadastrada com data: copia título, pergunta, resumo e buscas do arquivo e manda escrever o roteiro.
 * Use só com pauta que o dono liberou. Uso: npx tsx scripts/pauta-produzir.ts janeiro-2027-estilo-novo:2027-01-25
 */
import fs from "node:fs";
import { parse } from "yaml";
import { diaPlanejado } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { aprovarIdeia } from "../src/lib/fluxo";

const [nome, dia] = (process.argv[2] ?? "").split(":");
if (!/^[a-z0-9-]+$/.test(nome) || !/^\d{4}-\d{2}-\d{2}$/.test(dia ?? "")) throw new Error("Use ARQUIVO:AAAA-MM-DD");
const { pautas } = parse(fs.readFileSync(`templates/pautas/${nome}.yaml`, "utf8")) as { pautas: { titulo: string; pergunta_central: string; resumo: string; termos_de_busca: string[]; dia?: string }[] };
const p = pautas.find((x) => x.dia === dia);
if (!p) throw new Error(`${nome} não tem pauta em ${dia}`);

const db = supabaseServico();
const { data, error } = await db.from("ideias").select("id, titulo, motivo").eq("status", "nova").like("motivo", "[estreia %");
if (error) throw new Error(error.message);
const achadas = (data ?? []).filter((i) => diaPlanejado(i.motivo).dia === dia);
if (achadas.length !== 1) throw new Error(`${dia}: ${achadas.length} pautas esperando produção`);
const { error: e } = await db.from("ideias").update({ titulo: p.titulo, pergunta_central: p.pergunta_central, resumo: p.resumo.trim(), termos_de_busca: p.termos_de_busca }).eq("id", achadas[0].id);
if (e) throw new Error(e.message);
console.log(`PRODUZIR ${dia}: "${achadas[0].titulo}" vira "${p.titulo}" | vídeo ${await aprovarIdeia(achadas[0].id)}`);

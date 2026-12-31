import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import * as fluxo from "@/lib/fluxo";
import { responderBotao, tirarBotoes } from "@/lib/integracoes/telegram";

type Atualizacao = {
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number; chat: { id: number }; text?: string } };
};

function segredoConfere(req: NextRequest) {
  // O Telegram só aceita A-Z, a-z, 0-9, _ e - no segredo; por isso usamos o hash (hex) do que foi cadastrado.
  const bruto = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  const esperado = bruto.length >= 16 ? createHash("sha256").update(bruto).digest("hex") : "";
  const recebido = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  return esperado.length >= 16 && recebido.length === esperado.length && timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado));
}

/** Botões das mensagens do bot. Só aceita o seu chat (TELEGRAM_CHAT_ID) e o segredo do webhook. */
export async function POST(req: NextRequest) {
  if (!segredoConfere(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const u = (await req.json()) as Atualizacao;
  const cb = u.callback_query;
  if (!cb?.data || !cb.message) return NextResponse.json({ ok: true });
  if (String(cb.message.chat.id) !== process.env.TELEGRAM_CHAT_ID) {
    await responderBotao(cb.id, "Sem permissão.");
    return NextResponse.json({ ok: true });
  }

  const [acao, id] = cb.data.split(":");
  let resultado = "Essa decisão já foi tomada.";
  if (acao === "ia" && (await fluxo.aprovarIdeia(id))) resultado = "Pauta aprovada. O roteiro será feito na conversa do projeto.";
  if (acao === "id" && (await fluxo.descartarIdeia(id))) resultado = "Pauta descartada.";
  if (acao === "ra" && (await fluxo.aprovarRoteiro(id))) resultado = "Roteiro aprovado. Produzindo o vídeo.";
  if (acao === "rn" && (await fluxo.pedirNovoRoteiro(id, ""))) resultado = "Pedido anotado. A nova versão será feita na conversa do projeto.";
  if (acao === "fa" && (await fluxo.aprovarFinal(id))) resultado = "Aprovado. Vou publicar no próximo horário da agenda.";
  if (acao === "fr" && (await fluxo.rejeitarFinal(id, ""))) resultado = "Vídeo rejeitado. Ele continua privado no YouTube.";

  await responderBotao(cb.id, resultado);
  // Na mensagem de pautas há vários botões: só tira os botões quando a decisão encerra a mensagem.
  if (acao !== "ia" && acao !== "id") await tirarBotoes(cb.message.chat.id, cb.message.message_id, `✔ ${resultado}`, cb.message.text ?? "");
  return NextResponse.json({ ok: true });
}

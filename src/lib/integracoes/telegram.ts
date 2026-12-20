/**
 * Bot do Telegram para aprovar pelo celular. Crie o bot com @BotFather, mande /start para ele e
 * descubra seu chat_id em https://api.telegram.org/bot<TOKEN>/getUpdates. Sem token, as mensagens são ignoradas.
 */
export type Botao = { texto: string; dados?: string; url?: string };

function api(metodo: string, corpo: unknown) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return Promise.resolve(null);
  return fetch(`https://api.telegram.org/bot${token}/${metodo}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  })
    .then((r) => r.json())
    .catch((e) => console.warn(`Telegram ${metodo} falhou:`, e));
}

export function escaparHtml(t: string) {
  return t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export async function avisar(texto: string, botoes: Botao[][] = []) {
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!chat) return;
  await api("sendMessage", {
    chat_id: chat,
    text: texto.slice(0, 4000),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(botoes.length
      ? { reply_markup: { inline_keyboard: botoes.map((l) => l.map((b) => (b.url ? { text: b.texto, url: b.url } : { text: b.texto, callback_data: b.dados }))) } }
      : {}),
  });
}

export async function responderBotao(callbackId: string, texto: string) {
  await api("answerCallbackQuery", { callback_query_id: callbackId, text: texto.slice(0, 190) });
}

export async function tirarBotoes(chatId: number, mensagemId: number, rodape: string, textoOriginal: string) {
  await api("editMessageText", { chat_id: chatId, message_id: mensagemId, text: `${textoOriginal}\n\n${rodape}`.slice(0, 4000), link_preview_options: { is_disabled: true } });
}

export function linkPainel(caminho: string) {
  return `${(process.env.APP_URL ?? "").replace(/\/$/, "")}${caminho}`;
}

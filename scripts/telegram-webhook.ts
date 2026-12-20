/**
 * Liga os botões do Telegram ao painel (rode uma vez depois do deploy na Vercel).
 * Uso: npx tsx --env-file=.env scripts/telegram-webhook.ts
 */
import { createHash } from "node:crypto";

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const bruto = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
if (bruto && bruto.length < 16) {
  console.log("TELEGRAM_WEBHOOK_SECRET precisa ter pelo menos 16 caracteres");
  process.exit(1);
}
// O Telegram só aceita A-Z, a-z, 0-9, _ e -: enviamos o hash (hex) do segredo, e o painel faz o mesmo.
const segredo = bruto && createHash("sha256").update(bruto).digest("hex");
const app = process.env.APP_URL?.replace(/\/$/, "");
if (!token || !segredo || !app) {
  console.log("Preencha TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET e APP_URL no .env");
  process.exit(1);
}
const r = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ url: `${app}/api/telegram`, secret_token: segredo, allowed_updates: ["callback_query"] }),
});
const j = (await r.json()) as { ok?: boolean; description?: string };
console.log(j.ok ? "Webhook configurado." : `Erro: ${j.description}`);
if (!j.ok) process.exit(1);

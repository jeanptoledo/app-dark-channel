/**
 * Liga os botões do Telegram ao painel (rode uma vez depois do deploy na Vercel).
 * Uso: npx tsx --env-file=.env scripts/telegram-webhook.ts
 */
const token = process.env.TELEGRAM_BOT_TOKEN;
const segredo = process.env.TELEGRAM_WEBHOOK_SECRET;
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
export {};

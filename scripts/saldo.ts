/** Saldo das APIs pagas (sem mostrar chaves): ElevenLabs (caracteres do plano) e Anthropic (teste de 1 token). */
const chave = process.env.ELEVENLABS_API_KEY;
if (chave) {
  const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": chave } });
  if (r.ok) {
    const s = (await r.json()) as { tier: string; character_count: number; character_limit: number; next_character_count_reset_unix?: number; status?: string };
    const resta = s.character_limit - s.character_count;
    const reset = s.next_character_count_reset_unix ? new Date(s.next_character_count_reset_unix * 1000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "?";
    console.log(`ElevenLabs: plano ${s.tier} (${s.status ?? "?"}), usados ${s.character_count} de ${s.character_limit} caracteres, restam ${resta} (~${Math.floor(resta / 11000)} vídeos de 10 min). Renova em ${reset}.`);
  } else console.log(`ElevenLabs: não consegui ler o saldo (${r.status}). A chave pode não ter a permissão "User: read".`);
}
if (process.env.ANTHROPIC_API_KEY) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "oi" }] }),
  });
  const corpo = await r.text();
  console.log(`Anthropic: ${r.ok ? "com crédito (chamada de teste OK)" : /credit balance/i.test(corpo) ? "SEM CRÉDITO" : `erro ${r.status}`}`);
}
export {};

/**
 * Acorda o worker no GitHub Actions assim que algo entra na fila (em vez de esperar o ciclo de 2 horas).
 * Opcional: precisa de GITHUB_WORKER_TOKEN (token fine-grained só deste repositório, permissão Actions: leitura e escrita)
 * e GITHUB_REPO (ex.: jeanptoledo/app-dark-channel) na Vercel. Sem eles, não faz nada.
 */
export async function acordarWorker() {
  const token = process.env.GITHUB_WORKER_TOKEN;
  const repo = process.env.GITHUB_REPO;
  if (!token || !repo) return false;
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/worker.yml/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { agora: "false" } }),
  }).catch(() => null);
  if (!r?.ok) console.warn("Não consegui acordar o worker:", r?.status);
  return !!r?.ok;
}

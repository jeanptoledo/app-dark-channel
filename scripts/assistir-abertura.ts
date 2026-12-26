/**
 * Assiste ao primeiro minuto de vídeos públicos no player normal do YouTube (navegador, sem baixar o vídeo) e anota
 * um quadro a cada 2 s e a legenda que aparece. Se o YouTube pedir login ou bloquear, só registra e passa ao próximo.
 * Uso: npx tsx scripts/assistir-abertura.ts ID,ID [segundos]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const ids = (process.argv[2] ?? "").split(",").filter((x) => /^[\w-]{11}$/.test(x));
const segundos = Number(process.argv[3] ?? 62);
const imprimir = (x: string) => new Promise((ok) => process.stdout.write(`${x}\n`, ok));

const navegador = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const assistir = async (id: string) => {
  const contexto = await navegador.newContext({ locale: "pt-BR", viewport: { width: 1280, height: 720 } });
  const p = await contexto.newPage();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "abertura-"));
  try {
    await p.goto(`https://www.youtube.com/watch?v=${id}&hl=pt`, { waitUntil: "domcontentloaded", timeout: 40_000 });
    await p.getByRole("button", { name: /Rejeitar tudo|Reject all/ }).first().click({ timeout: 2500 }).catch(() => undefined);
    await p.waitForSelector("video", { timeout: 20_000 });
    await p.waitForTimeout(4000);
    const erro = await p.locator(".ytp-error, yt-playability-error-supported-renderers").first().innerText({ timeout: 500 }).catch(() => "");
    if (erro) { await imprimir(`ABR ${id} recusado pelo YouTube: ${erro.replace(/\s+/g, " ").slice(0, 200)}`); return; }
    await p.evaluate(() => { const v = document.querySelector("video")!; if (v.paused) void v.play(); });
    // Anúncio passa inteiro: só começa a contar quando o vídeo de verdade entra.
    for (let i = 0; i < 120 && (await p.locator(".ad-showing").count()); i++) await p.waitForTimeout(1000);
    const cc = p.locator(".ytp-subtitles-button");
    if ((await cc.getAttribute("aria-pressed", { timeout: 2000 }).catch(() => null)) === "false") await cc.click({ force: true, timeout: 2000 }).catch(() => undefined);
    await p.evaluate(() => { document.querySelector("video")!.currentTime = 0; });
    const legenda: string[] = [];
    let quadro = 0, parado = 0;
    while (quadro * 2 < segundos && parado < 120) {
      const t = await p.evaluate(() => document.querySelector("video")!.currentTime);
      const l = (await p.locator(".ytp-caption-segment").allInnerTexts().catch(() => [])).join(" ").trim();
      if (l && l !== legenda.at(-1)?.replace(/^\S+ /, "")) legenda.push(`${t.toFixed(1)}s ${l}`);
      if (t >= quadro * 2) { await p.locator("video").first().screenshot({ path: path.join(dir, `${String(quadro).padStart(3, "0")}.png`), timeout: 8000 }); quadro++; parado = 0; } else parado++;
      await p.waitForTimeout(250);
    }
    await imprimir(`ABR ${id} ${await p.title()} | ${quadro} quadros`);
    for (const l of legenda) await imprimir(`LEG ${id} ${l}`);
    if (!quadro) return;
    const folha = path.join(dir, "folha.jpg");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "1", "-i", path.join(dir, "%03d.png"), "-vf", `scale=384:216:force_original_aspect_ratio=decrease,pad=384:216:(ow-iw)/2:(oh-ih)/2,tile=5x${Math.ceil(quadro / 5)}`, "-frames:v", "1", "-q:v", "4", folha]);
    for (const l of (await fs.readFile(folha)).toString("base64").match(/.{1,3000}/g) ?? []) await imprimir(`IMG ${id}.jpg ${l}`);
  } catch (e) {
    await imprimir(`ABR ${id} erro: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    await imprimir(`ABR ${id} página: ${p.url()} | ${(await p.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400)}`);
  } finally {
    await contexto.close();
  }
};
for (const id of ids) await assistir(id);
await navegador.close();

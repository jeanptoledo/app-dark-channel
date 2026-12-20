import { spawn } from "node:child_process";

/** Roda um programa (ffmpeg, ffprobe, fc-match) e devolve a saída; erro com as últimas linhas do stderr. */
export function executar(programa: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(programa, args, { stdio: ["ignore", "pipe", "pipe"], cwd });
    let saida = "";
    let erro = "";
    p.stdout.on("data", (d) => (saida += d));
    p.stderr.on("data", (d) => {
      erro += d;
      if (erro.length > 20_000) erro = erro.slice(-10_000);
    });
    p.on("error", (e) => reject(new Error(`Não consegui rodar ${programa}: ${e.message}. Ele está instalado?`)));
    p.on("close", (codigo) =>
      codigo === 0 ? resolve(saida) : reject(new Error(`${programa} falhou (código ${codigo}):\n${erro.split("\n").slice(-12).join("\n")}`)),
    );
  });
}

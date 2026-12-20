import type { Metadata } from "next";
import { FormEntrar } from "./FormEntrar";

export const metadata: Metadata = { title: "Entrar" };

export default async function Entrar({ searchParams }: { searchParams: Promise<{ volta?: string; erro?: string }> }) {
  const { volta, erro } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="cartao w-full max-w-sm">
        <h1 className="mb-1 text-xl font-semibold">Dark Studio</h1>
        <p className="mb-5 text-sm text-suave">Entre para aprovar pautas, roteiros e vídeos.</p>
        <FormEntrar volta={volta ?? "/painel"} erroInicial={erro === "sem-acesso" ? "Este login não tem acesso ao painel." : null} />
      </div>
    </main>
  );
}

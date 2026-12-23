import Link from "next/link";
import { exigirAdmin } from "@/lib/auth";
import { Avisos } from "@/components/Avisos";
import { sair } from "../entrar/acoes";

const MENU = [
  { href: "/painel", nome: "Aprovações" },
  { href: "/painel/pautas", nome: "Pautas" },
  { href: "/painel/agenda", nome: "Agenda" },
  { href: "/painel/canais", nome: "Canais" },
  { href: "/painel/consumo", nome: "Consumo" },
  { href: "/painel/conta", nome: "Conta" },
];

export default async function LayoutPainel({ children }: { children: React.ReactNode }) {
  const u = await exigirAdmin();
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <header className="flex flex-wrap items-center gap-4 border-b border-linha py-4">
        <Link href="/painel" className="text-lg font-semibold">Dark Studio</Link>
        <nav className="flex gap-1 text-sm">
          {MENU.map((m) => (
            <Link key={m.href} href={m.href} className="rounded-md px-3 py-1.5 text-suave hover:bg-cartao hover:text-texto">{m.nome}</Link>
          ))}
        </nav>
        <form action={sair} className="ml-auto flex items-center gap-3 text-sm text-suave">
          <span>{u.nome || u.email}</span>
          <button className="hover:text-texto">Sair</button>
        </form>
      </header>
      <main className="pt-6">{children}</main>
      <Avisos />
    </div>
  );
}

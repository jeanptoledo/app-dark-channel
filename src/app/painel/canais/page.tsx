import type { Metadata } from "next";
import { Botao } from "@/components/Botao";
import { stringify } from "yaml";
import { supabaseServico } from "@/lib/core/banco";
import { alternarCanal, pedirPautas } from "../acoes";
import { EditorTemplate } from "./EditorTemplate";

export const metadata: Metadata = { title: "Canais" };
export const dynamic = "force-dynamic";

export default async function Canais({ searchParams }: { searchParams: Promise<{ youtube?: string; nome?: string }> }) {
  const { youtube, nome } = await searchParams;
  const db = supabaseServico();
  const [{ data: canais }, { data: segredos }] = await Promise.all([
    db.from("canais").select("id, nome, template_slug, template, youtube_canal_nome, ativo").order("criado_em"),
    db.from("canais_segredos").select("canal_id, youtube_refresh_token"),
  ]);
  const conectado = new Set((segredos ?? []).filter((s) => s.youtube_refresh_token).map((s) => s.canal_id));

  return (
    <div className="flex flex-col gap-6">
      {youtube === "ok" && <p className="cartao border-ok text-sm text-ok">YouTube conectado.</p>}
      {youtube === "canal-errado" && (
        <p className="cartao border-destaque text-sm text-destaque">
          Você escolheu o canal &quot;{nome}&quot;, que não é o deste canal. Clique em Conectar YouTube de novo e, na tela do Google,
          escolha o canal da marca (não a sua conta pessoal).
        </p>
      )}
      {youtube === "erro" && <p className="cartao border-destaque text-sm text-destaque">Não deu para conectar o YouTube. Tente de novo.</p>}
      {!canais?.length && (
        <p className="text-suave">Nenhum canal. No terminal: <code>npm run canal -- criar templates/historia-misterios.yaml &quot;Nome do canal&quot;</code></p>
      )}
      {canais?.map((c) => (
        <section key={c.id} className="cartao flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h2 className="text-lg font-semibold">{c.nome}</h2>
              <p className="text-xs text-suave">
                Template {c.template_slug} · {c.ativo ? "ativo" : "pausado"} ·{" "}
                {conectado.has(c.id) ? `YouTube: ${c.youtube_canal_nome}` : "YouTube não conectado"}
              </p>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              <a href={`/api/youtube/conectar?canal=${c.id}`} className="botao-secundario">{conectado.has(c.id) ? "Reconectar YouTube" : "Conectar YouTube"}</a>
              <form action={pedirPautas.bind(null, c.id)}><Botao className="botao-secundario" mensagem="Pedido de pautas na fila.">Gerar pautas</Botao></form>
              <form action={alternarCanal.bind(null, c.id, !c.ativo)}><Botao className="botao-secundario" mensagem={c.ativo ? "Canal pausado." : "Canal ativado."}>{c.ativo ? "Pausar" : "Ativar"}</Botao></form>
            </div>
          </div>
          <details>
            <summary className="cursor-pointer text-sm text-suave hover:text-texto">Editar template (voz, estilo, formato, agenda)</summary>
            <div className="mt-3"><EditorTemplate canalId={c.id} yaml={stringify(c.template)} /></div>
          </details>
        </section>
      ))}
    </div>
  );
}

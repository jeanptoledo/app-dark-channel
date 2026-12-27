import { NextResponse, type NextRequest } from "next/server";
import { usuarioAtual } from "@/lib/auth";
import { supabaseServico } from "@/lib/core/banco";
import { lerEstado } from "@/lib/estado";
import { meuCanal, trocarCodigo } from "@/lib/integracoes/youtube";

export async function GET(req: NextRequest) {
  const voltar = (r: string) => NextResponse.redirect(new URL(`/painel/canais?youtube=${r}`, req.url));
  if (!(await usuarioAtual())) return NextResponse.redirect(new URL("/entrar", req.url));
  const codigo = req.nextUrl.searchParams.get("code");
  const canalId = lerEstado(req.nextUrl.searchParams.get("state") ?? "");
  if (!codigo || !canalId) return voltar("erro");
  try {
    const { accessToken, refreshToken } = await trocarCodigo(codigo);
    const yt = await meuCanal(accessToken);
    const db = supabaseServico();
    const { data: canal } = await db.from("canais").select("template").eq("id", canalId).single();
    const esperado = (canal?.template as { identidade?: { youtube_canal_id?: string } } | null)?.identidade?.youtube_canal_id;
    if (esperado && yt.id !== esperado) {
      return NextResponse.redirect(new URL(`/painel/canais?youtube=canal-errado&nome=${encodeURIComponent(yt.nome)}`, req.url));
    }
    await db.from("canais_segredos").upsert({ canal_id: canalId, youtube_refresh_token: refreshToken, atualizado_em: new Date().toISOString() });
    // Envios que esperavam a reconexão voltam para a fila já.
    await db.from("tarefas").update({ executar_apos: new Date().toISOString() }).eq("canal_id", canalId).eq("tipo", "publicar").eq("status", "pendente").ilike("erro", "Google OAuth%");
    await db.from("canais").update({ youtube_canal_id: yt.id, youtube_canal_nome: yt.nome }).eq("id", canalId);
    return voltar("ok");
  } catch (e) {
    console.error("Conectar YouTube:", e);
    return voltar("erro");
  }
}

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
    await db.from("canais_segredos").upsert({ canal_id: canalId, youtube_refresh_token: refreshToken, atualizado_em: new Date().toISOString() });
    await db.from("canais").update({ youtube_canal_id: yt.id, youtube_canal_nome: yt.nome }).eq("id", canalId);
    return voltar("ok");
  } catch (e) {
    console.error("Conectar YouTube:", e);
    return voltar("erro");
  }
}

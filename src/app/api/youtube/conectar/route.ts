import { NextResponse, type NextRequest } from "next/server";
import { usuarioAtual } from "@/lib/auth";
import { assinarEstado } from "@/lib/estado";
import { urlAutorizacao } from "@/lib/integracoes/youtube";

export async function GET(req: NextRequest) {
  if (!(await usuarioAtual())) return NextResponse.redirect(new URL("/entrar", req.url));
  const canal = req.nextUrl.searchParams.get("canal");
  if (!canal) return NextResponse.json({ erro: "canal obrigatório" }, { status: 400 });
  return NextResponse.redirect(urlAutorizacao(assinarEstado(canal)));
}

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// "state" do OAuth assinado: o retorno do Google só é aceito para o canal que o admin pediu, nos últimos 15 min.
const chave = () => {
  const k = process.env.SUPABASE_SECRET_KEY;
  if (!k) throw new Error("Falta SUPABASE_SECRET_KEY");
  return k;
};

export function assinarEstado(canalId: string) {
  const corpo = `${canalId}.${Date.now()}`;
  return `${corpo}.${createHmac("sha256", chave()).update(corpo).digest("base64url")}`;
}

export function lerEstado(estado: string): string | null {
  const [canalId, quando, assinatura] = estado.split(".");
  if (!canalId || !quando || !assinatura) return null;
  const esperado = createHmac("sha256", chave()).update(`${canalId}.${quando}`).digest("base64url");
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Date.now() - Number(quando) > 15 * 60_000) return null;
  return canalId;
}

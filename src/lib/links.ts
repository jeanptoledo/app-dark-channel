import { unstable_cache } from "next/cache";
import { supabaseServico } from "@/lib/core/banco";

/**
 * Link assinado de um arquivo do Storage, o MESMO por até 3 h para a mesma versão. Assinar de novo a cada atualização
 * da página muda o endereço, e o navegador baixa prévias e capas outra vez (tráfego da Supabase, limite de 30/12/2026).
 * A janela de 3 h na chave garante que nunca saia um link vencido (ele vale 7 h).
 */
const assinar = unstable_cache(
  async (balde: string, caminho: string, _versao: string, _janela: number, baixarComo?: string) => {
    const { data, error } = await supabaseServico().storage.from(balde).createSignedUrl(caminho, 7 * 3600, baixarComo ? { download: baixarComo } : undefined);
    if (error || !data) throw new Error(error?.message ?? "sem link"); // erro não fica guardado
    return data.signedUrl;
  },
  ["link-assinado"],
  { revalidate: 3 * 3600 },
);

export const linkAssinado = (balde: string, caminho: string, versao: string, baixarComo?: string): Promise<string | null> =>
  assinar(balde, caminho, versao, Math.floor(Date.now() / (3 * 3600_000)), baixarComo).catch(() => null);

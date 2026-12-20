"use client";
import { useActionState } from "react";
import { salvarTemplate } from "../acoes";

export function EditorTemplate({ canalId, yaml }: { canalId: string; yaml: string }) {
  const [msg, acao, salvando] = useActionState(salvarTemplate.bind(null, canalId), null);
  return (
    <form action={acao} className="flex flex-col gap-2">
      <textarea name="yaml" defaultValue={yaml} spellCheck={false} rows={24} className="campo font-mono text-xs leading-relaxed" />
      <div className="flex items-center gap-3">
        <button className="botao-principal" disabled={salvando}>{salvando ? "Salvando..." : "Salvar template"}</button>
        {msg && <p className={`text-sm ${msg.startsWith("Template salvo") ? "text-ok" : "text-destaque"}`}>{msg}</p>}
      </div>
    </form>
  );
}

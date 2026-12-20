import type { Metadata } from "next";
import { exigirAdmin } from "@/lib/auth";
import { FormSenha } from "./FormSenha";

export const metadata: Metadata = { title: "Conta" };

export default async function Conta() {
  const u = await exigirAdmin();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Conta</h1>
      <p className="text-sm text-suave">{u.email}</p>
      <FormSenha />
    </div>
  );
}

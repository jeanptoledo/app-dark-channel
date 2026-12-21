/** Cores das tags de voz: cada voz do canal pega uma, pela ordem em que foi cadastrada. */
const CORES = [
  "bg-sky-500/15 text-sky-300 border-sky-500/40",
  "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/40",
  "bg-amber-500/15 text-amber-300 border-amber-500/40",
  "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  "bg-rose-500/15 text-rose-300 border-rose-500/40",
  "bg-violet-500/15 text-violet-300 border-violet-500/40",
  "bg-lime-500/15 text-lime-300 border-lime-500/40",
  "bg-orange-500/15 text-orange-300 border-orange-500/40",
];

function corDa(nome: string, vozes: string[]) {
  let i = vozes.indexOf(nome);
  if (i < 0) i = [...nome].reduce((a, c) => a + c.charCodeAt(0), 0);
  return CORES[i % CORES.length];
}

/** Tag com o nome da voz do narrador, numa cor própria para cada voz. */
export function TagVoz({ nome, vozes = [] }: { nome: string; vozes?: string[] }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${corDa(nome, vozes)}`} title="Voz do narrador">
      🎙 {nome}
    </span>
  );
}

"use client";
import { useActionState, useEffect } from "react";
import { avisar } from "@/components/Avisos";
import { salvarConfiguracoes } from "../acoes";

export type ConfigBasica = {
  duracao: number; ppm: number; segCena: number;
  abertura: boolean; aberturaSeg: number; capitulos: boolean; legendas: boolean;
  vozes: string[]; vozAtual: string; velocidade: number;
  reais: boolean; clipes: boolean; qtdClipes: number; estilo: string;
  volume: number; variacoes: number;
  shorts: boolean; qtdShorts: number; horaShorts: string;
  porSemana: number; horarioSemana: string;
  aprovaPauta: boolean; aprovaRoteiro: boolean; checagem: boolean;
  revisaoFinal: boolean; pesquisaFunda: boolean; esqueleto: boolean; completude: boolean; comite: boolean; ciclos: number; notaMinima: number; arte: boolean;
  ideias: number; temas: string; vetados: string;
  licoesPauta: string; licoesPlano: string; licoesTitulo: string;
};

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border border-linha p-3">
      <legend className="px-1 text-sm font-semibold">{titulo}</legend>
      {children}
    </fieldset>
  );
}
function Campo({ rotulo, dica, children }: { rotulo: string; dica?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{rotulo}</span>
      {children}
      {dica && <span className="text-xs text-suave">{dica}</span>}
    </label>
  );
}
function Liga({ nome, rotulo, dica, ligado }: { nome: string; rotulo: string; dica?: string; ligado: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" name={nome} defaultChecked={ligado} className="mt-0.5 h-5 w-5 accent-[var(--color-destaque)]" />
      <span>
        {rotulo}
        {dica && <span className="block text-xs text-suave">{dica}</span>}
      </span>
    </label>
  );
}

export function ConfigCanal({ canalId, c }: { canalId: string; c: ConfigBasica }) {
  const [msg, acao, salvando] = useActionState(salvarConfiguracoes.bind(null, canalId), null);
  useEffect(() => {
    if (msg) avisar(msg, msg.startsWith("Configurações salvas") ? "ok" : "erro");
  }, [msg]);
  const vol = c.volume <= 0.13 ? "0.12" : c.volume >= 0.24 ? "0.26" : "0.18";
  return (
    <form action={acao} className="flex flex-col gap-4">
      <Secao titulo="Vídeo">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Campo rotulo="Duração (minutos)"><input name="duracao" type="number" min={1} max={60} step={1} defaultValue={c.duracao} className="campo" /></Campo>
          <Campo rotulo="Ritmo da fala" dica="palavras por minuto">
            <input name="ppm" type="number" min={110} max={190} step={5} defaultValue={c.ppm} className="campo" />
          </Campo>
          <Campo rotulo="Troca de imagem" dica="segundos por cena">
            <input name="segCena" type="number" min={4} max={20} step={1} defaultValue={c.segCena} className="campo" />
          </Campo>
        </div>
        <Liga nome="abertura" rotulo="Abertura com título" dica="Alguns segundos só de música e vinheta, o narrador fala o título e então começa." ligado={c.abertura} />
        <Campo rotulo="Segundos antes do título"><input name="aberturaSeg" type="number" min={0} max={10} step={1} defaultValue={c.aberturaSeg} className="campo w-28" /></Campo>
        <Liga nome="capitulos" rotulo="Capítulos" dica="Introdução apresenta os capítulos; título e vinheta na tela a cada capítulo." ligado={c.capitulos} />
        <Liga nome="legendas" rotulo="Legendas na tela" ligado={c.legendas} />
      </Secao>

      <Secao titulo="Voz">
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Voz padrão">
            <select name="voz" defaultValue={c.vozAtual} className="campo">
              {c.vozes.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Velocidade" dica="1,00 = normal">
            <input name="velocidade" type="number" min={0.8} max={1.2} step={0.02} defaultValue={c.velocidade} className="campo" />
          </Campo>
        </div>
      </Secao>

      <Secao titulo="Imagens e clipes">
        <Liga nome="reais" rotulo="Imagens reais da história primeiro" dica="Fotos, gravuras e mapas do Wikimedia Commons, conferidos pelo juiz de relevância; a IA desenha o resto." ligado={c.reais} />
        <Liga nome="clipes" rotulo="Clipes animados (Higgsfield)" dica="Cerca de US$ 0,50 por clipe." ligado={c.clipes} />
        <Campo rotulo="Clipes por vídeo"><input name="qtdClipes" type="number" min={1} max={6} defaultValue={c.qtdClipes} className="campo w-28" /></Campo>
        <Campo rotulo="Estilo das imagens de IA" dica="Em inglês, vale para toda imagem desenhada.">
          <textarea name="estilo" defaultValue={c.estilo} rows={3} className="campo text-xs" />
        </Campo>
      </Secao>

      <Secao titulo="Shorts">
        <Liga nome="shorts" rotulo="Cortar Shorts verticais de cada vídeo" ligado={c.shorts} />
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Shorts por vídeo"><input name="qtdShorts" type="number" min={0} max={6} defaultValue={c.qtdShorts} className="campo" /></Campo>
          <Campo rotulo="Horários dos Shorts" dica="O animado sai 1 hora depois do vídeo. Os outros saem 1 por dia, no primeiro horário livre."><input name="horaShorts" placeholder="12:00, 15:00, 20:00, 09:00" defaultValue={c.horaShorts} className="campo" /></Campo>
        </div>
      </Secao>

      <Secao titulo="Som e miniatura">
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Volume da música">
            <select name="volume" defaultValue={vol} className="campo">
              <option value="0.12">Baixo</option>
              <option value="0.18">Normal</option>
              <option value="0.26">Alto</option>
            </select>
          </Campo>
          <Campo rotulo="Opções de miniatura">
            <select name="variacoes" defaultValue={String(c.variacoes)} className="campo">
              <option value="1">1</option><option value="2">2</option><option value="3">3</option>
            </select>
          </Campo>
        </div>
      </Secao>

      <Secao titulo="Agenda e aprovações">
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Vídeos por semana"><input name="porSemana" type="number" min={0} max={21} defaultValue={c.porSemana} className="campo" /></Campo>
          <Campo rotulo="Horários de estreia" dica="segunda a domingo, Brasília"><input name="horarioSemana" defaultValue={c.horarioSemana} className="campo" /></Campo>
        </div>
        <Liga nome="aprovaPauta" rotulo="Aprovar pautas antes do roteiro" ligado={c.aprovaPauta} />
        <Liga nome="aprovaRoteiro" rotulo="Aprovar roteiro antes da produção" ligado={c.aprovaRoteiro} />
        <Liga nome="checagem" rotulo="Checagem de fatos do roteiro" ligado={c.checagem} />
        <Liga nome="revisaoFinal" rotulo="Conferência de fatos com o Opus, antes do comitê e depois das reescritas" ligado={c.revisaoFinal} />
        <Liga nome="pesquisaFunda" rotulo="Pesquisa funda: mais artigos e fontes da web antes do roteiro" ligado={c.pesquisaFunda} />
        <p className="text-xs text-suave">O OK final antes de publicar é sempre obrigatório.</p>
      </Secao>

      <Secao titulo="Comitê editorial do roteiro">
        <Liga nome="comite" rotulo="Comitê avalia e melhora o roteiro antes de você ler" ligado={c.comite} />
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Máximo de ciclos" dica="Trava de segurança. Cada ciclo custa uns US$ 0,15."><input name="ciclos" type="number" min={0} max={8} defaultValue={c.ciclos} className="campo" /></Campo>
          <Campo rotulo="Meta de nota" dica="De 0 a 10. Reescreve até chegar; se o comitê vir que não chega, para e avisa."><input name="notaMinima" type="number" min={0} max={10} step={0.5} defaultValue={c.notaMinima} className="campo" /></Campo>
        </div>
        <Liga nome="completude" rotulo="Comitê confere se a história está completa e clara, antes e depois do roteiro" ligado={c.completude} />
        <Liga nome="esqueleto" rotulo="Comitê aprova gancho, capítulos e final antes da escrita" ligado={c.esqueleto} />
        <Liga nome="arte" rotulo="Diretor de arte recomenda a imagem de cada cena" ligado={c.arte} />
        <p className="text-xs text-suave">Historiador, roteirista de retenção, editor de narração e diretor de arte dão nota e pedem melhorias.</p>
      </Secao>

      <Secao titulo="Pautas">
        <Campo rotulo="Pautas por rodada"><input name="ideias" type="number" min={1} max={30} defaultValue={c.ideias} className="campo w-28" /></Campo>
        <Campo rotulo="Temas do canal" dica="Um por linha."><textarea name="temas" defaultValue={c.temas} rows={5} className="campo text-sm" /></Campo>
        <Campo rotulo="Assuntos proibidos" dica="Um por linha."><textarea name="vetados" defaultValue={c.vetados} rows={3} className="campo text-sm" /></Campo>
      </Secao>

      <Secao titulo="O que aprendemos com os números">
        <p className="text-xs text-suave">Uma lição por linha. São pistas que pesam na avaliação, não regras. Apague ou troque quando os números mostrarem outra coisa; vale a partir do próximo vídeo.</p>
        <Campo rotulo="Na escolha da pauta" dica="Somam ou tiram no máximo 1,5 ponto da nota de views."><textarea name="licoesPauta" defaultValue={c.licoesPauta} rows={6} className="campo text-sm" /></Campo>
        <Campo rotulo="Na abertura e no plano do vídeo"><textarea name="licoesPlano" defaultValue={c.licoesPlano} rows={5} className="campo text-sm" /></Campo>
        <Campo rotulo="No título e na capa"><textarea name="licoesTitulo" defaultValue={c.licoesTitulo} rows={5} className="campo text-sm" /></Campo>
      </Secao>

      <div className="sticky bottom-2 flex items-center gap-3">
        <button className="botao-principal" disabled={salvando}>
          {salvando && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
          {salvando ? "Salvando..." : "Salvar configurações"}
        </button>
      </div>
    </form>
  );
}

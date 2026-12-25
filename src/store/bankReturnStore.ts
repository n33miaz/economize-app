import { create } from "zustand";

/** O que voltou da página de conexão, como foi lido do endereço. */
export type RetornoDoBanco = ({ itemId: string } | { erro: string }) & {
  marca: string;
  /** O endereço de onde ele saiu. */
  url: string;
};

interface VisitaState {
  /** O retorno lido e ainda não tratado. */
  retorno: RetornoDoBanco | null;
  /**
   * De quem é o retorno à espera: a última pessoa com sessão neste aparelho
   * quando ele chegou. `undefined` é "ainda não se sabe".
   */
  dono: string | null | undefined;
  /**
   * O resumo do último endereço inicial lido neste processo (ver
   * `resumoDoEndereco`). É comparado, e não só marcado como lido: o Android
   * pode destruir a tela e manter o processo, e o link seguinte chega como um
   * endereço inicial novo.
   */
  aberturaLida: string | null;
  /** Os retornos sendo tratados agora: a repetição de um deles não faz nada. */
  emCurso: string[];
  /** A conexão foi registrada e falta levar a pessoa ao Extrato. */
  conectado: boolean;
  /** Quem entra não é quem saiu. Ver a implementação. */
  resetDeOutraPessoa: () => void;
  /** Esquece tudo o que é da pessoa ("apagar dados locais", conta excluída). */
  reset: () => void;
}

/**
 * Um número que identifica o endereço sem guardá-lo: ele traz o identificador
 * da conexão, e a comparação tem de sobreviver a "apagar dados locais". Sem
 * ela, o sistema devolveria o mesmo endereço inicial às telas remontadas, e a
 * conexão de quem apagou os dados seria registrada na conta de quem entrou.
 */
export function resumoDoEndereco(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i += 1) {
    h = (Math.imul(h, 33) ^ url.charCodeAt(i)) >>> 0;
  }
  return `${url.length}:${h.toString(16)}`;
}

const vazio = () => ({
  retorno: null,
  dono: undefined,
  emCurso: [] as string[],
  conectado: false,
});

/**
 * O que se sabe do retorno nesta visita. Mora fora do componente porque as
 * rotas podem ser remontadas (a troca de senha obrigatória faz isso), e fora
 * do connectorStore porque aquele é zerado em toda entrada — e o retorno que
 * chegou sem sessão tem justamente de atravessar o login.
 */
export const useBankReturnStore = create<VisitaState>((set, get) => ({
  ...vazio(),
  aberturaLida: null,

  // Sem dono conhecido (ninguém usou o aparelho antes) o retorno segue à
  // espera: quem está entrando é a primeira pessoa, e ele é dela
  resetDeOutraPessoa: () => {
    const { retorno, dono } = get();
    set(retorno && dono === null ? { ...vazio(), retorno, dono } : vazio());
  },

  // `aberturaLida` fica: é do processo, e não diz qual foi o endereço
  reset: () => set(vazio()),
}));

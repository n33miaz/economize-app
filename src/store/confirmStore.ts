import { create } from "zustand";

import { summarizeErrorForLog } from "../services/requestFailure";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  // Ação irreversível pinta o botão de confirmar com o token de perigo
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  // Para fluxos em que recusar também é resposta (ex.: "Agora não" da
  // biometria); dispara no botão de cancelar, toque fora, Esc e voltar
  onCancel?: () => void;
}

interface ConfirmState {
  /** A pergunta na tela: esperando resposta ou, com `running`, já confirmada. */
  request: ConfirmOptions | null;
  /** A ação confirmada que ainda roda. Um objeto por resposta, e não um
   *  booleano: a mesma pergunta pode voltar antes de a primeira terminar. */
  running: object | null;
  ask: (options: ConfirmOptions) => void;
  /** Responde `request`, se é ela que está na tela esperando resposta. */
  confirm: (request: ConfirmOptions) => Promise<void>;
  cancel: (request: ConfirmOptions) => void;
  dismiss: () => void;
  /** Fim de sessão: fecha o diálogo sem responder por ninguém. */
  reset: () => void;
}

// Quem chamou é quem sabe o que a falha significa para o usuário (e mostra o
// toast). Aqui só não pode ESCAPAR: um handler de toque que rejeita vira
// unhandled rejection, que no navegador é erro de console sem nada na tela.
// Só o resumo: a ação quase sempre é uma chamada à API, e o erro do axios
// inteiro despejaria o Bearer e o corpo enviado no console
const runAnswer = async (answer: () => void | Promise<void>) => {
  try {
    await answer();
  } catch (error) {
    console.error("Resposta da confirmação falhou:", summarizeErrorForLog(error));
  }
};

// `Alert.alert` do react-native-web é `static alert() {}` — um no-op silencioso.
// Todo diálogo de confirmação do app passava por ele, então no navegador sair da
// conta, excluir categoria e remover transação simplesmente não faziam nada.
// A fila é de um: um segundo `ask` substitui o pedido anterior, que é o
// comportamento que o Alert nativo já tinha.
//
// Cada pergunta é respondida UMA vez, e quem garante é este store: ela deixa de
// esperar resposta ANTES de o callback ser chamado. Assim ele pode lançar, ou
// perguntar outra coisa, sem prender o diálogo nem ser chamado de novo.
export const useConfirmStore = create<ConfirmState>((set, get) => ({
  request: null,
  running: null,
  ask: (options) => {
    const { request, running } = get();
    set({ request: options, running: null });
    // Substituir sem avisar engoliria o onCancel do pedido anterior — e para
    // fluxos como o da biometria, recusar É uma resposta que precisa fluir.
    // O já confirmado não recebe a recusa: a resposta dele foi outra
    if (request && !running) void runAnswer(() => request.onCancel?.());
  },
  confirm: async (request) => {
    if (get().request !== request || get().running) return;
    const running = {};
    set({ running });
    await runAnswer(() => request.onConfirm());
    // Outra pergunta pode ter tomado o lugar enquanto a ação rodava
    if (get().running === running) set({ request: null, running: null });
  },
  cancel: (request) => {
    if (get().request !== request || get().running) return;
    set({ request: null });
    void runAnswer(() => request.onCancel?.());
  },
  dismiss: () => set({ request: null, running: null }),
  // Fim de sessão. O pedido guarda título, mensagem ("Excluir a categoria
  // Mesada do Pedro?") e o callback de quem saiu: aberto por cima do Login,
  // mostraria o texto e — pior — deixaria quem entra CONFIRMAR a ação do
  // outro. Sem chamar `onCancel`: ele é a resposta de uma pessoa, e aqui
  // ninguém respondeu
  reset: () => set({ request: null, running: null }),
}));

// Atalho para quem chama de fora de componente (handlers, stores)
export const askConfirm = (options: ConfirmOptions) =>
  useConfirmStore.getState().ask(options);

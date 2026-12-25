/**
 * @jest-environment jsdom
 */
import React, { act } from "react";
import { BackHandler, Text, TouchableOpacity } from "react-native";

import ConfirmDialog from "../ConfirmDialog";
import {
  askConfirm,
  useConfirmStore,
  type ConfirmOptions,
} from "../../store/confirmStore";

// O defeito mora no DOM: quem tem o foco, a ordem dos ouvintes e o clique que
// o navegador deriva do Enter. Por isso aqui o componente é desenhado pelo
// react-native-web, e não pelo renderizador de teste
jest.mock("react-native", () => jest.requireActual("react-native-web"));

// O projeto não tem os tipos do react-dom: só o que o teste usa
interface Root {
  render: (node: React.ReactNode) => void;
  unmount: () => void;
}
const { createRoot } = jest.requireActual<{
  createRoot: (container: HTMLElement) => Root;
}>("react-dom/client");

/**
 * Uma tecla como o navegador a entrega: o `keydown` no elemento com o foco e,
 * se ninguém o cancelar, o clique que o Enter e o Espaço fazem num botão (o
 * do Espaço só sai ao soltar a tecla). O jsdom não deriva esse clique.
 */
const teclar = (key: string, repeat = false, shiftKey = false) => {
  const alvo = document.activeElement as HTMLElement;
  const seguiu = alvo.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      repeat,
      shiftKey,
      bubbles: true,
      cancelable: true,
    }),
  );
  if (seguiu && key === "Enter" && alvo.tagName === "BUTTON") alvo.click();
  // Tecla segurada ainda não foi solta
  if (repeat) return;
  const solta = document.activeElement as HTMLElement;
  solta.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
  if (seguiu && key === " " && solta === alvo && alvo.tagName === "BUTTON") {
    alvo.click();
  }
};

describe("ConfirmDialog no navegador", () => {
  let raiz: Root;
  let area: HTMLElement;
  const atras = jest.fn();
  let voltar: () => void = () => {};

  const botao = (rotulo: string) =>
    Array.from(area.querySelectorAll<HTMLElement>("button")).find(
      (b) => b.textContent === rotulo,
    )!;

  const perguntar = (opcoes: Partial<ConfirmOptions> = {}) => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const pedido = {
      title: "Confirma?",
      confirmLabel: "Sim",
      cancelLabel: "Não",
      onConfirm,
      onCancel,
      ...opcoes,
    };
    act(() => askConfirm(pedido));
    return { pedido, onConfirm, onCancel };
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    // No navegador ele só reclama no console de não existir
    jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_, handler) => {
        voltar = handler;
        return { remove: () => {} };
      });
    useConfirmStore.setState({ request: null });
    atras.mockReset();
    area = document.createElement("div");
    document.body.appendChild(area);
    raiz = createRoot(area);
    act(() =>
      raiz.render(
        <>
          <TouchableOpacity accessibilityRole="button" onPress={atras}>
            <Text>Atrás</Text>
          </TouchableOpacity>
          <ConfirmDialog />
        </>,
      ),
    );
  });

  afterEach(() => {
    act(() => raiz.unmount());
    area.remove();
  });

  it("Enter com o foco no botão de trás confirma uma vez e não o aciona", async () => {
    atras.mockImplementation(() => perguntar({ title: "De novo?" }));
    botao("Atrás").focus();
    const { onConfirm, onCancel } = perguntar();

    await act(async () => teclar("Enter"));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(atras).not.toHaveBeenCalled();
    expect(useConfirmStore.getState().request).toBeNull();
  });

  it("Enter com o foco em cancelar só cancela", async () => {
    const { onConfirm, onCancel } = perguntar();
    botao("Não").focus();

    await act(async () => teclar("Enter"));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(useConfirmStore.getState().request).toBeNull();
  });

  it("Enter com o foco em confirmar confirma uma vez", async () => {
    const { onConfirm, onCancel } = perguntar();
    botao("Sim").focus();

    await act(async () => teclar("Enter"));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("dois Enter rápidos rodam a ação uma vez", async () => {
    let terminar: () => void = () => {};
    const onConfirm = jest.fn(
      () => new Promise<void>((resolve) => (terminar = resolve)),
    );
    perguntar({ onConfirm });

    // No mesmo `act` não há render entre as teclas
    await act(async () => {
      teclar("Enter");
      teclar("Enter");
    });
    await act(async () => terminar());

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("dois Escape rápidos respondem uma vez, e a tecla não passa do diálogo", async () => {
    const daTela = jest.fn();
    document.addEventListener("keydown", daTela);
    const { onConfirm, onCancel } = perguntar();

    await act(async () => {
      teclar("Escape");
      teclar("Escape");
    });
    document.removeEventListener("keydown", daTela);

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(daTela).not.toHaveBeenCalled();
  });

  it("segurar o Enter que abriu a pergunta não a responde", async () => {
    const { onConfirm } = perguntar();

    await act(async () => teclar("Enter", true));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(useConfirmStore.getState().request).not.toBeNull();
  });

  it("sem diálogo, o Enter é da tela", async () => {
    botao("Atrás").focus();

    await act(async () => teclar("Enter"));

    expect(atras).toHaveBeenCalledTimes(1);
  });

  describe("com o foco atrás do diálogo", () => {
    const comFocoAtras = () => {
      const pergunta = perguntar();
      botao("Atrás").focus();
      return pergunta;
    };

    it("Espaço não aciona o botão de trás nem responde", async () => {
      const { onConfirm, onCancel } = comFocoAtras();

      await act(async () => teclar(" "));

      expect(atras).not.toHaveBeenCalled();
      expect(onConfirm).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
    });

    it("Enter confirma uma vez, sem acionar o botão de trás", async () => {
      const { onConfirm } = comFocoAtras();

      await act(async () => teclar("Enter"));

      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(atras).not.toHaveBeenCalled();
    });

    it("Escape cancela uma vez", async () => {
      const { onConfirm, onCancel } = comFocoAtras();

      await act(async () => teclar("Escape"));

      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it("Tab entra no diálogo", async () => {
      comFocoAtras();

      await act(async () => teclar("Tab"));

      expect(document.activeElement).toBe(botao("Não"));
    });

    it("outra tecla leva o foco para o diálogo", async () => {
      comFocoAtras();

      await act(async () => teclar("a"));

      expect(document.activeElement).toBe(
        area.querySelector('[data-testid="confirm-dialog-card"]'),
      );
    });
  });

  describe("o foco", () => {
    it("entra no diálogo ao abrir e volta ao botão ao fechar", async () => {
      botao("Atrás").focus();
      perguntar();
      expect(document.activeElement!.getAttribute("role")).toBe("dialog");
      expect(document.activeElement!.getAttribute("aria-label")).toBe(
        "Confirma?",
      );

      await act(async () => teclar("Escape"));

      expect(document.activeElement).toBe(botao("Atrás"));
    });

    it("Tab dá a volta dentro do diálogo, nos dois sentidos", async () => {
      perguntar();
      const visitados: (string | null)[] = [];

      for (const shift of [false, false, false, true, true]) {
        await act(async () => teclar("Tab", false, shift));
        visitados.push(document.activeElement!.textContent);
      }

      expect(visitados).toEqual(["Não", "Sim", "Não", "Sim", "Não"]);
    });

    it("Tab com a ação rodando não sai do diálogo", async () => {
      let terminar: () => void = () => {};
      botao("Atrás").focus();
      perguntar({
        onConfirm: () => new Promise<void>((resolve) => (terminar = resolve)),
      });
      await act(async () => teclar("Enter"));

      await act(async () => teclar("Tab"));

      expect(document.activeElement!.getAttribute("role")).toBe("dialog");
      await act(async () => terminar());
      expect(document.activeElement).toBe(botao("Atrás"));
    });

    it("pergunta trocada tira o foco do botão da anterior", async () => {
      botao("Atrás").focus();
      perguntar();
      botao("Sim").focus();
      const { onConfirm } = perguntar({ title: "Outra?" });

      await act(async () => teclar(" "));
      expect(onConfirm).not.toHaveBeenCalled();

      await act(async () => teclar("Escape"));
      expect(document.activeElement).toBe(botao("Atrás"));
    });

    it("não volta quando a resposta já o levou a outro lugar", async () => {
      const campo = document.createElement("input");
      area.appendChild(campo);
      botao("Atrás").focus();
      perguntar({ onCancel: () => campo.focus() });

      await act(async () => teclar("Escape"));

      expect(document.activeElement).toBe(campo);
    });
  });

  it("Espaço num botão do diálogo o aciona uma vez", async () => {
    const { onConfirm, onCancel } = perguntar();
    botao("Não").focus();

    await act(async () => teclar(" "));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("segurar o Enter que respondeu não aciona o botão de trás", async () => {
    botao("Atrás").focus();
    perguntar();
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await act(async () => teclar("Enter", true));
    expect(atras).not.toHaveBeenCalled();

    // Solta e aperta de novo: agora a tecla é da tela
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter" }));
      teclar("Enter");
    });
    expect(atras).toHaveBeenCalledTimes(1);
  });

  describe("uma resposta por pergunta", () => {
    const TROCA = "a troca por outra pergunta";
    const formas: [string, "onConfirm" | "onCancel", () => void][] = [
      ["o botão de confirmar", "onConfirm", () => botao("Sim").click()],
      ["Enter", "onConfirm", () => teclar("Enter")],
      ["o botão de cancelar", "onCancel", () => botao("Não").click()],
      [
        "Enter em cancelar",
        "onCancel",
        () => {
          botao("Não").focus();
          teclar("Enter");
        },
      ],
      ["Escape", "onCancel", () => teclar("Escape")],
      [
        "o toque fora",
        "onCancel",
        () => area.querySelector<HTMLElement>('[aria-label="Não"]')!.click(),
      ],
      ["o voltar do aparelho", "onCancel", () => voltar()],
      [
        TROCA,
        "onCancel",
        () => askConfirm({ title: "Terceira", onConfirm: jest.fn() }),
      ],
    ];
    const casos = formas.flatMap(([forma, chamado, responder]) =>
      (["retorna", "lança", "pergunta de novo"] as const).map(
        (faz) => [forma, faz, chamado, responder] as const,
      ),
    );

    it.each(casos)("%s: a ação %s", async (forma, faz, chamado, responder) => {
      const aviso = jest.spyOn(console, "error").mockImplementation(() => {});
      const segunda = {
        title: "Segunda",
        onConfirm: jest.fn(),
        onCancel: jest.fn(),
      };
      const resposta = jest.fn(() => {
        if (faz === "lança") throw new Error("defeito");
        if (faz === "pergunta de novo") askConfirm(segunda);
      });
      const { pedido } = perguntar({ [chamado]: resposta });
      const outra = pedido[chamado === "onConfirm" ? "onCancel" : "onConfirm"];

      await act(async () => responder());
      const avisos = aviso.mock.calls.length;
      aviso.mockRestore();

      expect(resposta).toHaveBeenCalledTimes(1);
      expect(outra).not.toHaveBeenCalled();
      expect(segunda.onConfirm).not.toHaveBeenCalled();
      expect(segunda.onCancel).not.toHaveBeenCalled();
      const semNova = forma === TROCA ? "Terceira" : undefined;
      expect(useConfirmStore.getState().request?.title).toBe(
        faz === "pergunta de novo" ? "Segunda" : semNova,
      );
      expect(avisos).toBe(faz === "lança" ? 1 : 0);
    });
  });
});

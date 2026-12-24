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
 * se ninguém o cancelar, o clique que o Enter faz num botão. O jsdom não
 * deriva esse clique.
 */
const teclar = (key: string, repeat = false) => {
  const alvo = document.activeElement as HTMLElement;
  const seguiu = alvo.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      repeat,
      bubbles: true,
      cancelable: true,
    }),
  );
  if (seguiu && key === "Enter" && alvo.tagName === "BUTTON") alvo.click();
  alvo.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
};

describe("ConfirmDialog no navegador", () => {
  let raiz: Root;
  let area: HTMLElement;
  const atras = jest.fn();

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
      .mockReturnValue({ remove: () => {} });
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
});

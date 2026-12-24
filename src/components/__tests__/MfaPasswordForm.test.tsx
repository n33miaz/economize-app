import React from "react";
import { AccessibilityInfo } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import MfaPasswordForm from "../MfaPasswordForm";
import { SessionEndedError } from "../../services/requestFailure";
import { useConfirmStore } from "../../store/confirmStore";

const SENHA = "senha-de-teste";

type Props = React.ComponentProps<typeof MfaPasswordForm>;

const montar = (props: Partial<Props> = {}) => {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const onCancel = jest.fn();
  const tela = render(
    <MfaPasswordForm
      description="Confirme com sua senha."
      submitLabel="Continuar"
      submitAccessibilityLabel="Continuar cadastro"
      failureMessage="Não foi possível começar o cadastro."
      onSubmit={onSubmit}
      onCancel={onCancel}
      {...props}
    />,
  );
  const campo = () => tela.getByLabelText("Sua senha");
  const botao = () => tela.getByLabelText("Continuar cadastro");
  const enviar = async () => {
    fireEvent.changeText(campo(), SENHA);
    await act(async () => {
      fireEvent.press(botao());
    });
  };
  return { ...tela, onSubmit, onCancel, campo, botao, enviar };
};

const recusa = (detail?: string) => ({
  response: { status: 400, data: detail ? { detail } : {} },
});

describe("MfaPasswordForm", () => {
  beforeEach(() => {
    useConfirmStore.setState({ request: null });
  });

  it("aberto por um toque, já nasce com o foco no campo", () => {
    expect(montar({ autoFocus: true }).campo().props.autoFocus).toBe(true);
  });

  it("senha em branco mantém o botão desligado", () => {
    const { campo, botao, onSubmit } = montar();

    for (const vazia of ["", "   "]) {
      fireEvent.changeText(campo(), vazia);
      expect(botao().props.accessibilityState).toMatchObject({
        disabled: true,
      });
      fireEvent.press(botao());
    }

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("entrega a senha como foi digitada e esvazia o campo no sucesso", async () => {
    const { campo, botao, onSubmit } = montar();

    fireEvent.changeText(campo(), ` ${SENHA} `);
    await act(async () => {
      fireEvent.press(botao());
    });

    expect(onSubmit).toHaveBeenCalledWith(` ${SENHA} `);
    expect(campo().props.value).toBe("");
  });

  it("recusa mostra a frase do servidor, anuncia e esvazia o campo", async () => {
    const anunciar = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const { campo, enviar, getByRole } = montar({
      onSubmit: jest.fn().mockRejectedValue(recusa("A senha não confere.")),
    });

    await enviar();

    expect(getByRole("alert").props.children).toBe("A senha não confere.");
    expect(anunciar).toHaveBeenCalledWith("A senha não confere.");
    expect(campo().props.value).toBe("");
    anunciar.mockRestore();
  });

  it("recusa sem frase do servidor diz 'Senha incorreta.'", async () => {
    const { enviar, getByText } = montar({
      onSubmit: jest.fn().mockRejectedValue(recusa()),
    });

    await enviar();

    expect(getByText("Senha incorreta.")).toBeTruthy();
  });

  it("servidor com defeito NÃO culpa a senha", async () => {
    const { campo, enviar, getByText, queryByText } = montar({
      onSubmit: jest.fn().mockRejectedValue(new Error("defeito")),
    });

    await enviar();

    expect(getByText("Não foi possível começar o cadastro.")).toBeTruthy();
    expect(queryByText("Senha incorreta.")).toBeNull();
    expect(campo().props.value).toBe("");
  });

  it("sessão encerrada no caminho não mostra mensagem", async () => {
    const { campo, enviar, queryByRole } = montar({
      onSubmit: jest.fn().mockRejectedValue(new SessionEndedError()),
    });

    await enviar();

    expect(queryByRole("alert")).toBeNull();
    expect(campo().props.value).toBe("");
  });

  it("digitar de novo apaga a mensagem da tentativa anterior", async () => {
    const { campo, enviar, queryByRole } = montar({
      onSubmit: jest.fn().mockRejectedValue(recusa()),
    });
    await enviar();

    fireEvent.changeText(campo(), "outra");

    expect(queryByRole("alert")).toBeNull();
  });

  it("dois toques seguidos fazem um pedido só, e cancelar espera por ele", async () => {
    let terminar: () => void = () => {};
    const onSubmit = jest.fn(
      () => new Promise<void>((resolve) => (terminar = resolve)),
    );
    const { campo, botao, onCancel, getByLabelText } = montar({ onSubmit });
    fireEvent.changeText(campo(), SENHA);

    // No mesmo `act` não há render entre os toques: o botão ainda está
    // ligado no segundo, e só a trava interna o segura
    act(() => {
      const { onClick } = botao().props;
      const toque = { stopPropagation: () => {} };
      onClick(toque);
      onClick(toque);
    });
    fireEvent.press(botao());
    fireEvent.press(getByLabelText("Cancelar"));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await act(async () => terminar());
    expect(campo().props.value).toBe("");
  });

  it("cancelar esvazia o campo e não envia nada", () => {
    const { campo, getByLabelText, onCancel, onSubmit } = montar();
    fireEvent.changeText(campo(), SENHA);

    fireEvent.press(getByLabelText("Cancelar"));

    expect(campo().props.value).toBe("");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  describe("com confirmação", () => {
    const confirm = { title: "Desligar", confirmLabel: "Desligar" };

    it("só envia depois do diálogo, que não carrega a senha", async () => {
      const { enviar, onSubmit } = montar({ confirm });
      await enviar();

      const pedido = useConfirmStore.getState().request!;
      expect(pedido.title).toBe("Desligar");
      expect(JSON.stringify(pedido)).not.toContain(SENHA);
      expect(onSubmit).not.toHaveBeenCalled();

      await act(async () => pedido.onConfirm());

      expect(onSubmit).toHaveBeenCalledWith(SENHA);
    });

    it("recusar o diálogo esvazia o campo", async () => {
      const { campo, enviar, onSubmit } = montar({ confirm });
      await enviar();

      act(() => useConfirmStore.getState().request!.onCancel!());

      await waitFor(() => expect(campo().props.value).toBe(""));
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("tela fechada esquece a senha: confirmar depois não envia", async () => {
      const { enviar, onSubmit, unmount } = montar({ confirm });
      await enviar();
      const pedido = useConfirmStore.getState().request!;

      unmount();
      await pedido.onConfirm();

      expect(onSubmit).not.toHaveBeenCalled();
    });
  });
});

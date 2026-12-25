import React from "react";
import { AccessibilityInfo } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import ConfirmDialog from "../ConfirmDialog";
import MfaPasswordForm from "../MfaPasswordForm";
import { SessionEndedError } from "../../services/requestFailure";
import { askConfirm, useConfirmStore } from "../../store/confirmStore";

const SENHA = "senha-de-teste";

type Props = React.ComponentProps<typeof MfaPasswordForm>;

const montar = (props: Partial<Props> = {}, dialogo?: React.ReactNode) => {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const onCancel = jest.fn();
  const tela = render(
    <>
      <MfaPasswordForm
        description="Confirme com sua senha."
        submitLabel="Continuar"
        submitAccessibilityLabel="Continuar cadastro"
        failureMessage="Não foi possível começar o cadastro."
        onSubmit={onSubmit}
        onCancel={onCancel}
        {...props}
      />
      {dialogo}
    </>,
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

  it("tela fechada com o pedido no caminho não anuncia nem mostra a falha", async () => {
    const anunciar = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    let falhar: (motivo: unknown) => void = () => {};
    const { enviar, unmount } = montar({
      onSubmit: jest.fn(
        () => new Promise<void>((_, reject) => (falhar = reject)),
      ),
    });
    await enviar();

    anunciar.mockClear();
    unmount();
    await act(async () => falhar(recusa("A senha não confere.")));

    expect(anunciar).not.toHaveBeenCalled();
    anunciar.mockRestore();
  });

  it("senha recusada depois de mostrada: a próxima nasce escondida", async () => {
    const { campo, enviar, getByLabelText } = montar({
      onSubmit: jest.fn().mockRejectedValue(recusa()),
    });
    fireEvent.changeText(campo(), SENHA);
    fireEvent.press(getByLabelText("Mostrar senha"));
    expect(campo().props.secureTextEntry).toBe(false);

    await enviar();
    fireEvent.changeText(campo(), "outra");

    expect(campo().props.secureTextEntry).toBe(true);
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

    it("tela fechada com a pergunta aberta fecha a pergunta", async () => {
      const { enviar, unmount } = montar({ confirm });
      await enviar();
      expect(useConfirmStore.getState().request).not.toBeNull();

      unmount();

      expect(useConfirmStore.getState().request).toBeNull();
    });

    it("tela fechada não fecha a pergunta de outra", async () => {
      const { enviar, unmount } = montar({ confirm });
      await enviar();
      const outra = { title: "Outra", onConfirm: jest.fn() };
      act(() => askConfirm(outra));

      unmount();

      expect(useConfirmStore.getState().request).toBe(outra);
    });

    it("tela fechada com o envio no caminho deixa o diálogo esperar por ele", async () => {
      let terminar: () => void = () => {};
      const { enviar, getByText, rerender } = montar(
        {
          confirm: { title: "Desligar?", confirmLabel: "Sim" },
          onSubmit: () => new Promise<void>((resolve) => (terminar = resolve)),
        },
        <ConfirmDialog />,
      );
      await enviar();
      fireEvent.press(getByText("Sim"));

      rerender(<ConfirmDialog />);
      expect(getByText("Desligar?")).toBeTruthy();

      await act(async () => terminar());
      expect(useConfirmStore.getState().request).toBeNull();
    });

    it("toque no mesmo instante em que a senha é esvaziada não pergunta", () => {
      const { botao, campo } = montar({ confirm });
      fireEvent.changeText(campo(), SENHA);

      // Sem render entre os dois: o botão ainda está ligado
      act(() => {
        const { onClick } = botao().props;
        campo().props.onChangeText("");
        onClick({ stopPropagation: () => {} });
      });

      expect(useConfirmStore.getState().request).toBeNull();
    });

    describe("um segundo toque com a pergunta aberta", () => {
      const montarComDialogo = (props: Partial<Props> = {}) => {
        const pergunta = {
          title: "Desligar?",
          confirmLabel: "Sim",
          cancelLabel: "Não",
        };
        // Na mesma árvore: a biblioteca ignora toques na que não é a última
        const form = montar({ confirm: pergunta, ...props }, <ConfirmDialog />);
        const tocarDuasVezes = () => {
          fireEvent.changeText(form.campo(), SENHA);
          // Sem render entre os toques: só uma trava síncrona segura o segundo
          act(() => {
            const { onClick } = form.botao().props;
            const toque = { stopPropagation: () => {} };
            onClick(toque);
            onClick(toque);
          });
        };
        const responder = (rotulo: string) =>
          act(async () => {
            fireEvent.press(form.getByText(rotulo));
          });
        return { ...form, tocarDuasVezes, responder };
      };

      it("não troca a pergunta: confirmar envia a senha uma vez", async () => {
        const { onSubmit, responder, tocarDuasVezes } = montarComDialogo();

        tocarDuasVezes();
        await responder("Sim");

        expect(onSubmit.mock.calls).toEqual([[SENHA]]);
      });

      it("depois de cancelar, uma nova tentativa pergunta e envia", async () => {
        const { campo, onSubmit, responder, tocarDuasVezes } =
          montarComDialogo();
        tocarDuasVezes();
        await responder("Não");
        expect(campo().props.value).toBe("");

        tocarDuasVezes();
        await responder("Sim");

        expect(onSubmit.mock.calls).toEqual([[SENHA]]);
      });

      it("depois de confirmar e falhar, uma nova tentativa envia", async () => {
        const onSubmit = jest.fn().mockRejectedValue(recusa());
        const { responder, tocarDuasVezes } = montarComDialogo({ onSubmit });
        tocarDuasVezes();
        await responder("Sim");

        tocarDuasVezes();
        await responder("Sim");

        expect(onSubmit.mock.calls).toEqual([[SENHA], [SENHA]]);
      });

      it.each([
        ["a sessão termina", () => useConfirmStore.getState().reset()],
        [
          "outra pergunta a substitui",
          () => {
            askConfirm({ title: "Outra", onConfirm: jest.fn() });
            useConfirmStore.getState().dismiss();
          },
        ],
      ])("quando %s sem resposta, volta a perguntar", async (_, encerrar) => {
        const { onSubmit, responder, tocarDuasVezes } = montarComDialogo();
        tocarDuasVezes();
        act(encerrar);

        tocarDuasVezes();
        await responder("Sim");

        expect(onSubmit.mock.calls).toEqual([[SENHA]]);
      });
    });
  });
});

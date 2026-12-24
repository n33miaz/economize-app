import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import { summarizeErrorForLog } from "../services/requestFailure";
import { useConfirmStore, type ConfirmOptions } from "../store/confirmStore";
import { useTheme } from "../theme/ThemeProvider";
import { radius, shadow, spacing } from "../theme/ds";

/**
 * Largura do cartão: teto de 420 e, antes dele, a tela menos o respiro dos
 * dois lados. Nos 390 px do telefone o teto nunca é alcançado — o cartão fica
 * com 350, e são os 20 de cada lado (o `padding` da camada) que garantem
 * isso, porque `width: "100%"` é medido DENTRO desse padding. Um `maxWidth`
 * maior que a tela seria inofensivo aqui, mas alguém já leu o 420 como
 * "o diálogo vaza no iPhone"; a constante nomeada existe para a leitura ser
 * outra.
 */
export const DIALOG_MAX_WIDTH = 420;
export const DIALOG_GUTTER = spacing[5];

// Diálogo único do app, montado no App.tsx ao lado do Toast. Substitui o
// `Alert.alert`, que no react-native-web é um no-op silencioso. Estilo vem de
// `useTheme()` (e não de classes NativeWind) para nascer certo no tema claro.
//
// NÃO é mais um `Modal`: na nova arquitetura o Modal do Android entrega ao
// conteúdo uma caixa de tamanho zero — o diálogo virava cacos no canto
// superior esquerdo e nenhum botão respondia. Aqui a camada é uma View
// absoluta comum, e ela já fica acima de tudo porque o App.tsx a monta DEPOIS
// das rotas. A investigação inteira está em store/overlayStore.ts.
export default function ConfirmDialog() {
  const t = useTheme();
  const request = useConfirmStore((s) => s.request);
  const dismiss = useConfirmStore((s) => s.dismiss);
  const [busy, setBusy] = useState(false);

  const visible = request !== null;

  // O pedido cuja ação está rodando. O `busy` só chega no próximo render; a
  // segunda tecla chega antes
  const runningRef = useRef<ConfirmOptions | null>(null);
  const cancelRef = useRef<View>(null);
  const backdropRef = useRef<View>(null);

  // Cada pedido é respondido uma vez: vale enquanto é ele que está no store e
  // a ação dele ainda não começou
  const canAnswer = useCallback(
    () =>
      request !== null &&
      runningRef.current !== request &&
      useConfirmStore.getState().request === request,
    [request],
  );

  const handleCancel = useCallback(() => {
    if (!request || !canAnswer()) return;
    request.onCancel?.();
    dismiss();
  }, [request, canAnswer, dismiss]);

  const handleConfirm = useCallback(async () => {
    if (!request || !canAnswer()) return;
    try {
      // onConfirm pode ser async (excluir categoria vai à API): trava os
      // botões até resolver para não disparar a ação duas vezes
      runningRef.current = request;
      setBusy(true);
      await request.onConfirm();
    } catch (error) {
      // Quem chamou é quem sabe o que a falha significa para o usuário (e
      // mostra o toast). Aqui só não pode ESCAPAR: um handler de toque que
      // rejeita vira unhandled rejection, que no navegador é erro de console
      // sem nada na tela — e o diálogo já fechou pelo `finally`
      // Só o resumo: a ação quase sempre é uma chamada à API, e o erro do
      // axios inteiro despejaria o Bearer e o corpo enviado no console
      console.error("Ação confirmada falhou:", summarizeErrorForLog(error));
    } finally {
      // Outra pergunta pode ter tomado o lugar enquanto a ação rodava: ela
      // não foi respondida, e a trava dela não é esta
      if (runningRef.current === request) {
        runningRef.current = null;
        setBusy(false);
      }
      if (useConfirmStore.getState().request === request) dismiss();
    }
  }, [request, canAnswer, dismiss]);

  // O voltar do Android cancela. Era de graça enquanto isto era um `Modal`
  // (`onRequestClose`); sem ele, o voltar navegaria a tela de trás com um
  // diálogo aberto por cima
  useEffect(() => {
    if (!visible) return;
    const inscricao = BackHandler.addEventListener("hardwareBackPress", () => {
      handleCancel();
      return true;
    });
    return () => inscricao.remove();
  }, [visible, handleCancel]);

  // Esc cancela no navegador — no celular quem faz esse papel é o botão voltar.
  //
  // Na captura, e sem deixar seguir: o foco continua no botão que abriu a
  // pergunta, e o mesmo Enter o acionaria de novo. Por isso o Enter do botão
  // focado DENTRO do diálogo também é resolvido aqui
  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Enter") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Tecla segurada: é a que abriu a pergunta, e não uma resposta a ela
      if (event.repeat) return;
      // No react-native-web a ref é o próprio elemento
      const focused = document.activeElement as unknown;
      const onCancelButton =
        focused !== null &&
        (focused === cancelRef.current || focused === backdropRef.current);
      if (event.key === "Escape" || onCancelButton) handleCancel();
      else handleConfirm();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [visible, handleCancel, handleConfirm]);

  // A trava é do pedido, não do diálogo: outra pergunta nasce destravada
  useEffect(() => {
    setBusy(request !== null && runningRef.current === request);
  }, [request]);

  if (!request) return null;

  // Os dois fundos (danger e accent) foram validados contra text.inverse nos
  // dois temas na tabela de contraste do design system
  const confirmColor = request.destructive ? t.semantic.danger : t.accent.neon;

  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
      }}
    >
      <View
        testID="confirm-dialog-layer"
        style={{
          flex: 1,
          backgroundColor: t.background.overlay,
          alignItems: "center",
          justifyContent: "center",
          padding: DIALOG_GUTTER,
        }}
      >
        {/* Toque fora cancela, mesmo contrato do sheet */}
        <TouchableOpacity
          ref={backdropRef}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          activeOpacity={1}
          onPress={handleCancel}
          accessibilityLabel={request.cancelLabel ?? "Cancelar"}
        />
        <View
          testID="confirm-dialog-card"
          accessibilityViewIsModal
          style={[
            {
              width: "100%",
              maxWidth: DIALOG_MAX_WIDTH,
              backgroundColor: t.background.elevated,
              borderRadius: radius["2xl"],
              borderWidth: 1,
              borderColor: t.border.default,
              padding: spacing[6],
            },
            shadow.lg,
          ]}
        >
          <Text
            style={{
              color: t.text.primary,
              fontFamily: "Roboto_700Bold",
              fontSize: 18,
              marginBottom: request.message ? spacing[2] : spacing[5],
            }}
          >
            {request.title}
          </Text>

          {request.message ? (
            <Text
              style={{
                color: t.text.secondary,
                fontFamily: "Roboto_400Regular",
                fontSize: 14,
                lineHeight: 20,
                marginBottom: spacing[5],
              }}
            >
              {request.message}
            </Text>
          ) : null}

          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              gap: spacing[3],
            }}
          >
            <TouchableOpacity
              ref={cancelRef}
              onPress={handleCancel}
              disabled={busy}
              activeOpacity={0.85}
              accessibilityRole="button"
              style={{
                paddingHorizontal: spacing[5],
                paddingVertical: spacing[3],
                borderRadius: radius.full,
                borderWidth: 1,
                borderColor: t.border.default,
                opacity: busy ? 0.5 : 1,
              }}
            >
              <Text
                style={{
                  color: t.text.secondary,
                  fontFamily: "Roboto_700Bold",
                  fontSize: 14,
                }}
              >
                {request.cancelLabel ?? "Cancelar"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleConfirm}
              disabled={busy}
              activeOpacity={0.85}
              accessibilityRole="button"
              style={{
                paddingHorizontal: spacing[5],
                paddingVertical: spacing[3],
                borderRadius: radius.full,
                backgroundColor: confirmColor,
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text
                style={{
                  color: t.text.inverse,
                  fontFamily: "Roboto_700Bold",
                  fontSize: 14,
                }}
              >
                {request.confirmLabel ?? "Confirmar"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
}

import React, { useCallback, useEffect, useRef } from "react";
import {
  BackHandler,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import { useDialogKeyboard } from "../hooks/useDialogKeyboard";
import { useConfirmStore } from "../store/confirmStore";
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
  // A ação confirmada ainda roda (excluir categoria vai à API): os botões
  // ficam travados até ela terminar
  const busy = useConfirmStore((s) => s.running !== null);
  const confirm = useConfirmStore((s) => s.confirm);
  const cancel = useConfirmStore((s) => s.cancel);

  const visible = request !== null;

  const cardRef = useRef<View>(null);
  const cancelRef = useRef<View>(null);
  const backdropRef = useRef<View>(null);

  // Vai a pergunta desenhada, e não a que estiver no store: a segunda tecla
  // chega antes do render, e responderia a uma pergunta que ninguém leu
  const handleCancel = useCallback(() => {
    if (request) cancel(request);
  }, [request, cancel]);

  const handleConfirm = useCallback(() => {
    if (request) void confirm(request);
  }, [request, confirm]);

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

  // No navegador o Enter confirma, menos com o foco em quem cancela. O botão
  // focado também é resolvido aqui, porque a tecla não passa do diálogo
  const handleEnter = useCallback(
    (focused: unknown) => {
      const onCancelButton =
        focused !== null &&
        (focused === cancelRef.current || focused === backdropRef.current);
      if (onCancelButton) handleCancel();
      else handleConfirm();
    },
    [handleCancel, handleConfirm],
  );

  useDialogKeyboard({
    content: request,
    dialogRef: cardRef,
    onEnter: handleEnter,
    onEscape: handleCancel,
  });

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
          ref={cardRef}
          testID="confirm-dialog-card"
          accessibilityViewIsModal
          // O foco entra pelo cartão: é isto que o leitor de tela anuncia
          {...(Platform.OS === "web" && {
            role: "dialog",
            "aria-modal": true,
            "aria-label": request.title,
          })}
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

import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import {
  describeSaveFailure,
  isSessionEnded,
} from "../services/requestFailure";
import {
  askConfirm,
  useConfirmStore,
  type ConfirmOptions,
} from "../store/confirmStore";
import { useTheme } from "../theme/ThemeProvider";
import { radius, spacing } from "../theme/ds";
import FloatingLabelInput from "./FloatingLabelInput";

interface MfaPasswordFormProps {
  description: string;
  submitLabel: string;
  submitAccessibilityLabel: string;
  destructive?: boolean;
  /** Para o formulário aberto por um toque; o que já nasce na tela não rouba o foco. */
  autoFocus?: boolean;
  /** Pergunta antes de enviar. O diálogo nunca recebe a senha. */
  confirm?: Omit<ConfirmOptions, "onConfirm" | "onCancel">;
  /** Frase para a falha que não é da senha nem foi explicada pelo servidor. */
  failureMessage: string;
  /** Rejeitar mostra a mensagem aqui dentro. */
  onSubmit: (password: string) => Promise<void>;
  onCancel?: () => void;
}

/**
 * A senha que autoriza mexer na verificação em duas etapas.
 *
 * <p>Ela vive só aqui, enquanto o formulário está aberto: some no sucesso, na
 * falha, ao cancelar e ao fechar a tela.
 */
export default function MfaPasswordForm({
  description,
  submitLabel,
  submitAccessibilityLabel,
  destructive = false,
  autoFocus = false,
  confirm,
  failureMessage,
  onSubmit,
  onCancel,
}: MfaPasswordFormProps) {
  const t = useTheme();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // O diálogo mora num store: a ação dele lê a senha daqui em vez de levá-la
  const passwordRef = useRef("");
  // O `working` só chega no próximo render; o segundo toque chega antes
  const workingRef = useRef(false);
  const questionRef = useRef<ConfirmOptions | null>(null);
  const mountedRef = useRef(false);

  // Quem diz se a pergunta daqui ainda está aberta é o store: o fim da sessão
  // a fecha sem avisar ninguém
  const isAsking = () => {
    const { request } = useConfirmStore.getState();
    return request !== null && request === questionRef.current;
  };

  const change = (value: string) => {
    passwordRef.current = value;
    setPassword(value);
    setError(null);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      passwordRef.current = "";
      // A pergunta vai com o formulário, sem responder por ninguém: confirmar
      // sem ele não faria nada. Já confirmada, ela espera o envio
      if (!workingRef.current && isAsking()) useConfirmStore.getState().reset();
    };
  }, []);

  const send = async () => {
    const typed = passwordRef.current;
    if (workingRef.current || !typed.trim()) return;
    workingRef.current = true;
    setWorking(true);
    setError(null);
    let message = "";
    try {
      await onSubmit(typed);
    } catch (failure) {
      const refused =
        !isSessionEnded(failure) &&
        (failure as { response?: { status?: number } } | null)?.response
          ?.status === 400;
      message = describeSaveFailure(
        failure,
        refused ? "Senha incorreta." : failureMessage,
      );
    }
    workingRef.current = false;
    // A tela fechou antes da resposta: não há onde mostrar nem a quem avisar
    if (!mountedRef.current) return;
    setWorking(false);
    change("");
    // Vazia quando a sessão acabou: não há a quem avisar
    if (!message) return;
    setError(message);
    // O iOS não lê `accessibilityLiveRegion`
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(message);
    }
  };

  const submit = () => {
    if (!confirm) return send();
    // Pela ref, como no envio: o botão só se desliga no próximo render
    if (!passwordRef.current.trim()) return;
    // Perguntar de novo trocaria a pergunta aberta, e o store responderia a
    // primeira com o `onCancel`, que esvazia a senha
    if (workingRef.current || isAsking()) return;
    const question: ConfirmOptions = {
      ...confirm,
      onConfirm: send,
      onCancel: () => {
        if (mountedRef.current) change("");
      },
    };
    questionRef.current = question;
    askConfirm(question);
  };

  const disabled = working || !password.trim();
  const color = destructive ? t.semantic.danger : t.text.inverse;

  return (
    <View>
      <Text
        style={{
          color: t.text.secondary,
          fontSize: 14,
          lineHeight: 20,
          marginBottom: spacing[3],
        }}
      >
        {description}
      </Text>
      <View style={{ marginBottom: spacing[4] }}>
        <FloatingLabelInput
          label="Sua senha"
          value={password}
          onChangeText={change}
          error={error}
          editable={!working}
          autoFocus={autoFocus}
          secureTextEntry
        />
      </View>
      {error && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{
            color: t.semantic.danger,
            fontSize: 13,
            marginBottom: spacing[4],
          }}
        >
          {error}
        </Text>
      )}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={submitAccessibilityLabel}
        accessibilityState={{ disabled, busy: working }}
        disabled={disabled}
        onPress={submit}
        activeOpacity={0.85}
        style={{
          backgroundColor: destructive ? undefined : t.accent.neon,
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: destructive ? t.semantic.danger : t.accent.neon,
          paddingVertical: spacing[4],
          alignItems: "center",
          opacity: disabled ? 0.5 : 1,
        }}
      >
        {working ? (
          <ActivityIndicator color={color} />
        ) : (
          <Text style={{ color, fontWeight: "700" }}>{submitLabel}</Text>
        )}
      </TouchableOpacity>
      {onCancel && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Cancelar"
          disabled={working}
          onPress={() => {
            change("");
            onCancel();
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={{ marginTop: spacing[4], alignItems: "center" }}
        >
          <Text style={{ color: t.text.secondary, fontWeight: "600" }}>
            Cancelar
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

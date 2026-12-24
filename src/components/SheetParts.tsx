import React from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import X from "lucide-react-native/dist/esm/icons/x";

import { useTheme } from "../theme/ThemeProvider";
import { radius, spacing } from "../theme/ds";

interface HeaderProps {
  title: string;
  subtitle: string;
  onClose: () => void;
}

/** Título, subtítulo e o botão de fechar das folhas de valor. */
export function SheetHeader({ title, subtitle, onClose }: HeaderProps) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginBottom: spacing[3],
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text.primary, fontSize: 16, fontWeight: "800" }}>{title}</Text>
        <Text style={{ color: t.text.tertiary, fontSize: 12, marginTop: 2 }}>{subtitle}</Text>
      </View>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Fechar"
        hitSlop={8}
      >
        <X size={20} color={t.text.tertiary} />
      </Pressable>
    </View>
  );
}

/** A legenda miúda, em maiúsculas, acima de cada campo. */
export function SheetCaption({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Text
      style={{
        color: t.text.tertiary,
        fontSize: 10,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.5,
        marginTop: spacing[4],
      }}
    >
      {children}
    </Text>
  );
}

interface MoneyFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  label: string;
}

/** O campo de dinheiro; `label` é o que o leitor de tela diz. */
export function SheetMoneyField({ value, onChangeText, label }: MoneyFieldProps) {
  const t = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      keyboardType="decimal-pad"
      accessibilityLabel={label}
      placeholder="0,00"
      placeholderTextColor={t.text.tertiary}
      style={{
        color: t.text.primary,
        fontSize: 18,
        fontWeight: "700",
        borderWidth: 1,
        borderColor: t.border.subtle,
        borderRadius: radius.lg,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[3],
        marginTop: spacing[2],
      }}
    />
  );
}

interface SubmitButtonProps {
  label: string;
  text: string;
  busy: boolean;
  onPress: () => void;
}

/** A ação principal; ocupado, troca o texto pelo indicador e não aceita toque. */
export function SheetSubmitButton({ label, text, busy, onPress }: SubmitButtonProps) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy }}
      style={{
        height: 48,
        borderRadius: radius.xl,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: t.accent.neon,
        opacity: busy ? 0.5 : 1,
        marginTop: spacing[4],
      }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={t.text.inverse} />
      ) : (
        <Text style={{ color: t.text.inverse, fontWeight: "700", fontSize: 14 }}>{text}</Text>
      )}
    </Pressable>
  );
}

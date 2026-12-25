import { useEffect, type RefObject } from "react";
import { Platform } from "react-native";

interface DialogKeyboard {
  /** O que está aberto (`null` = fechado). Trocar recomeça o foco. */
  content: object | null;
  /** O cartão do diálogo. No react-native-web a ref é o próprio elemento. */
  dialogRef: RefObject<unknown>;
  /** Recebe quem tinha o foco quando a tecla chegou. */
  onEnter: (focused: Element | null) => void;
  onEscape: () => void;
}

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex="0"]:not([aria-disabled="true"])',
].join(",");

const stop = (event: KeyboardEvent) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/**
 * A tecla que respondeu pode continuar apertada depois de o diálogo fechar, e
 * o foco já voltou ao botão que o abriu: cada repetição o acionaria.
 */
const swallowRepeats = (key: string) => {
  const release = () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", release, true);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === key && event.repeat) stop(event);
    else release();
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", release, true);
};

/**
 * O teclado de um diálogo no navegador: o foco entra ao abrir, o Tab dá a
 * volta dentro dele, nenhuma tecla aciona o que está atrás e, ao fechar, o
 * foco volta a quem o tinha. No aparelho não faz nada.
 *
 * <p>Ao abrir, o foco vai para o cartão, e não para um botão: um Espaço
 * apertado sem querer não responde à pergunta.
 */
export function useDialogKeyboard({
  content,
  dialogRef,
  onEnter,
  onEscape,
}: DialogKeyboard) {
  const active = Platform.OS === "web" && content !== null;

  // Antes do efeito que move o foco: aqui ele ainda está em quem abriu
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      // O cartão já saiu da página e o foco dele caiu no `body`. Em qualquer
      // outro lugar, foi a resposta que o levou, e ele fica lá
      const focused = document.activeElement;
      if (focused && focused !== document.body) return;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [active]);

  useEffect(() => {
    const dialog = dialogRef.current as HTMLElement | null;
    if (!active || !dialog) return;
    dialog.tabIndex = -1;
    // O contorno do navegador é para controles, e o cartão não é um
    dialog.style.outline = "none";
    dialog.focus({ preventScroll: true });
  }, [active, content, dialogRef]);

  // Na captura: chega antes do botão focado e dos ouvintes da tela
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current as HTMLElement | null;
      if (!dialog) return;
      const { key } = event;
      const focused = document.activeElement;
      const withModifier = event.ctrlKey || event.altKey || event.metaKey;

      if (key === "Enter" || key === "Escape") {
        stop(event);
        // Tecla segurada: é a que abriu o diálogo, e não uma resposta a ele
        if (event.repeat) return;
        swallowRepeats(key);
        if (key === "Enter") onEnter(focused);
        else onEscape();
        return;
      }

      if (key === "Tab" && !withModifier) {
        stop(event);
        const stops = Array.from(
          dialog.querySelectorAll<HTMLElement>(FOCUSABLE),
        );
        const current = stops.indexOf(focused as HTMLElement);
        const next = event.shiftKey
          ? (current > 0 ? current : stops.length) - 1
          : (current + 1) % stops.length;
        // Com a ação rodando os botões estão desligados: fica no cartão
        (stops[next] ?? dialog).focus();
        return;
      }

      const onControl = focused !== dialog && dialog.contains(focused);
      if (onControl) return;
      if (key === " ") stop(event);
      if (!withModifier) dialog.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [active, dialogRef, onEnter, onEscape]);
}

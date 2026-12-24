// A linha "Baixar meus dados" com o download de verdade por baixo: a tela pode
// ser fechada e reaberta no meio, e só o fio é trocado.
import React from "react";
import { Platform, Share } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as FileSystem from "expo-file-system";

import Profile from "../Profile";
import { useAuthStore } from "../../store/authStore";
import { useUserStore } from "../../store/userStore";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  downloadAsync: jest.fn(),
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../store/serverStore", () => ({
  ...jest.requireActual("../../store/serverStore"),
  waitForServer: jest.fn().mockResolvedValue(true),
}));

jest.mock("../../utils/biometrics", () => ({
  biometricSupport: jest.fn().mockResolvedValue({ available: false }),
  enrollBiometrics: jest.fn(),
  forgetBiometrics: jest.fn(),
}));

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    canGoBack: () => true,
    getState: () => ({ index: 0, routes: [{ name: "Perfil" }] }),
  }),
  useRoute: () => ({ params: {} }),
  useIsFocused: () => true,
  useFocusEffect: (efeito: () => void | (() => void)) => {
    const React = require("react");
    React.useEffect(efeito, []);
  },
}));

const baixar = FileSystem.downloadAsync as jest.Mock;
const original = Platform.OS;
const plataforma = (os: string) =>
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });

const abrir = async () => {
  const tela = render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <Profile />
    </SafeAreaProvider>,
  );
  const linha = () => tela.getByLabelText(/^Baixar meus dados/);
  await waitFor(linha);
  return { tela, linha };
};
const tocar = (linha: () => Parameters<typeof fireEvent.press>[0]) =>
  act(async () => {
    fireEvent.press(linha());
    await new Promise((ok) => setTimeout(ok, 10));
  });

describe("Perfil — exportação em curso", () => {
  let soltar: (() => void)[];

  beforeEach(() => {
    plataforma("ios");
    soltar = [];
    baixar.mockReset().mockImplementation(
      () =>
        new Promise((ok) => {
          soltar.push(() => ok({ status: 200 }));
        }),
    );
    jest
      .spyOn(Share, "share")
      .mockClear()
      .mockResolvedValue({ action: "sharedAction" } as never);
    useAuthStore.setState({ token: "de-a", userName: "Ana" });
    useUserStore.setState({
      fetchMe: jest.fn().mockResolvedValue(undefined),
      fetchStats: jest.fn().mockResolvedValue(undefined),
    } as never);
  });
  afterEach(() => plataforma(original));

  const terminar = () =>
    act(async () => {
      soltar.forEach((ok) => ok());
      await new Promise((ok) => setTimeout(ok, 10));
    });

  it("baixar meus dados: dois toques rápidos fazem UM download só", async () => {
    const { linha } = await abrir();

    await act(async () => {
      fireEvent.press(linha());
      fireEvent.press(linha());
      await new Promise((ok) => setTimeout(ok, 10));
    });
    const pedidos = baixar.mock.calls.length;
    await terminar();

    expect(pedidos).toBe(1);
  });

  it("reabrir a tela mostra o download em curso, e outro toque não pede nada", async () => {
    const antes = await abrir();
    await tocar(antes.linha);
    antes.tela.unmount();

    const { tela, linha } = await abrir();
    const emCurso = tela.queryByText("Preparando o arquivo…");
    await tocar(linha);
    const pedidos = baixar.mock.calls.length;
    await terminar();

    expect(emCurso).toBeTruthy();
    expect(pedidos).toBe(1);
    expect(Share.share).toHaveBeenCalledTimes(1);
    expect(tela.queryByText("Preparando o arquivo…")).toBeNull();
  });

  it("outra conta não encontra a linha presa pelo download da anterior", async () => {
    const { tela, linha } = await abrir();
    await tocar(linha);
    act(() => useAuthStore.setState({ token: "de-b", userName: "Bia" }));
    const livre = tela.queryByText("Preparando o arquivo…") === null;
    await tocar(linha);
    const pedidos = baixar.mock.calls.length;
    await terminar();

    expect(livre).toBe(true);
    expect(pedidos).toBe(2);
    expect(Share.share).toHaveBeenCalledTimes(1);
  });
});

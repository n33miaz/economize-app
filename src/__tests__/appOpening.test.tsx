// A abertura do app e a limpeza das exportações interrompidas: a primeira tela
// não depende do disco.
import React from "react";
import { render } from "@testing-library/react-native";
import * as FileSystem from "expo-file-system";

import App from "../../App";

jest.mock("../../global.css", () => ({}), { virtual: true });
jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  readDirectoryAsync: jest.fn(),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: { children: unknown }) => children,
}));
jest.mock("expo-font", () => ({ useFonts: () => [true, null] }));
jest.mock("@expo-google-fonts/roboto/400Regular", () => ({}));
jest.mock("@expo-google-fonts/roboto/700Bold", () => ({}));
jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn(),
}));

// `function`, que sobe com os mocks: o `import` do App roda antes de um `const`
function mockNada() {
  return { __esModule: true, default: () => null };
}
function mockFilhos() {
  return {
    __esModule: true,
    default: ({ children }: { children: unknown }) => children,
  };
}
jest.mock("../routes", () => {
  const { Text } = require("react-native");
  return { __esModule: true, default: () => <Text>primeira tela</Text> };
});
jest.mock("../components/Toast", () => mockNada());
jest.mock("../components/ConfirmDialog", () => mockNada());
jest.mock("../components/ServerWakeOverlay", () => mockNada());
jest.mock("../components/NewVersionSheet", () => mockNada());
jest.mock("../components/UpdateBanner", () => mockNada());
jest.mock("../components/BiometricGate", () => mockFilhos());
jest.mock("../components/PasswordChangeGate", () => mockFilhos());
jest.mock("../components/UpdateRequiredGate", () => mockFilhos());

const lerCache = FileSystem.readDirectoryAsync as jest.Mock;

beforeEach(() => {
  lerCache.mockReset();
  (FileSystem.deleteAsync as jest.Mock).mockClear();
});

describe("abertura do app", () => {
  it("apaga uma vez as exportações que uma execução anterior deixou", async () => {
    lerCache.mockResolvedValue(["economize-1700000000000-1", "fonte.ttf"]);

    const tela = render(<App />);
    await tela.findByText("primeira tela");
    tela.rerender(<App />);

    expect(lerCache).toHaveBeenCalledTimes(1);
    expect((FileSystem.deleteAsync as jest.Mock).mock.calls).toEqual([
      ["file:///cache/economize-1700000000000-1", { idempotent: true }],
    ]);
  });

  it("a primeira tela não espera a limpeza", async () => {
    lerCache.mockReturnValue(new Promise(() => {}));

    const tela = render(<App />);

    await tela.findByText("primeira tela");
    expect(lerCache).toHaveBeenCalledTimes(1);
  });

  it("um disco que falha não muda a abertura", async () => {
    lerCache.mockRejectedValue(new Error("disco"));

    const tela = render(<App />);

    await tela.findByText("primeira tela");
    expect(lerCache).toHaveBeenCalledTimes(1);
  });
});

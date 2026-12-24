import AsyncStorage from "@react-native-async-storage/async-storage";

import { jaTratado, lembrarTratado, marcaDoLink } from "../bankReturnLog";

const ler = AsyncStorage.getItem as jest.Mock;
const gravar = AsyncStorage.setItem as jest.Mock;

describe("bankReturnLog", () => {
  let disco: string | null;

  beforeEach(() => {
    disco = null;
    ler.mockImplementation(async () => disco);
    gravar.mockImplementation(async (_chave: string, valor: string) => {
      disco = valor;
    });
  });

  it("lê a marca do link, com ou sem fragmento", () => {
    expect(marcaDoLink("economize:///?conexao=1000#item=x")).toBe("1000");
    expect(marcaDoLink("https://site.test/?a=1&conexao=2")).toBe("2");
    expect(marcaDoLink("economize:///#item=x&conexao=3")).toBe("");
  });

  it("compara o identificador junto com a marca", async () => {
    await lembrarTratado("x", "1000");

    expect(await jaTratado("x", "1000")).toBe(true);
    expect(await jaTratado("x", "2000")).toBe(false);
    expect(await jaTratado("y", "1000")).toBe(false);
  });

  it("lembra só dos mais recentes", async () => {
    for (let i = 0; i < 11; i += 1) await lembrarTratado("x", String(i));

    expect(await jaTratado("x", "0")).toBe(false);
    expect(await jaTratado("x", "1")).toBe(true);
    expect(await jaTratado("x", "10")).toBe(true);
  });

  it.each(["{quebrado", '"texto"'])(
    "conteúdo ilegível (%s) conta como nada tratado",
    async (conteudo) => {
      disco = conteudo;
      expect(await jaTratado("x", "1000")).toBe(false);
    },
  );

  it("armazenamento indisponível não derruba o retorno", async () => {
    ler.mockRejectedValue(new Error("indisponível"));
    gravar.mockRejectedValue(new Error("indisponível"));

    await expect(lembrarTratado("x", "1000")).resolves.toBeUndefined();
    expect(await jaTratado("x", "1000")).toBe(false);
  });
});

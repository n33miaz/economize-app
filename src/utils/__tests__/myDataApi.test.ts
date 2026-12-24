import api, {
  deleteMyAccount,
  fetchMyDataZip,
  myDataExportRequest,
  myDataFileName,
} from "../../services/api";
import { useAuthStore } from "../../store/authStore";

/** O contrato com a API: `exportMyData` e `deleteMyAccount` do UserController. */
describe("contrato de exportar e excluir a conta", () => {
  const adapter = jest.fn();
  const original = api.defaults.adapter;

  beforeEach(() => {
    adapter.mockReset();
    adapter.mockImplementation(async (config) => ({
      data: null,
      status: 204,
      statusText: "",
      headers: {},
      config,
    }));
    api.defaults.adapter = adapter;
    useAuthStore.setState({ token: "t" });
  });
  afterEach(() => {
    api.defaults.adapter = original;
    useAuthStore.setState({ token: null });
  });

  it("exclui por DELETE /users/me, com a senha e o código no corpo", async () => {
    await deleteMyAccount("senha", "123456");

    const pedido = adapter.mock.calls[0][0];
    expect(pedido.method).toBe("delete");
    expect(pedido.url).toBe("/users/me");
    expect(JSON.parse(pedido.data)).toEqual({
      password: "senha",
      code: "123456",
    });
    expect(String(pedido.headers["Content-Type"])).toMatch(/application\/json/);
  });

  it("sem segundo fator, o código não vai no corpo", async () => {
    await deleteMyAccount("senha");

    expect(JSON.parse(adapter.mock.calls[0][0].data)).toEqual({
      password: "senha",
    });
  });

  it("espera a exclusão, que desfaz as conexões bancárias antes de responder", async () => {
    await deleteMyAccount("senha");

    expect(adapter.mock.calls[0][0].timeout).toBeGreaterThanOrEqual(120000);
  });

  it("baixa o ZIP por GET /users/me/export, como binário", async () => {
    await fetchMyDataZip();

    expect(adapter.mock.calls[0][0]).toMatchObject({
      method: "get",
      url: "/users/me/export",
      responseType: "blob",
    });
  });

  it("o download nativo leva a mesma rota, a sessão e a versão", () => {
    const { url, headers } = myDataExportRequest();

    expect(url).toBe(`${api.defaults.baseURL}/users/me/export`);
    expect(headers).toMatchObject({
      Authorization: "Bearer t",
      "X-App-Version": expect.any(String),
      "X-App-Platform": expect.any(String),
    });
  });

  it("o nome do arquivo é o que a API sugere", () => {
    expect(myDataFileName(new Date("2026-11-13T12:00:00Z"))).toBe(
      "economize-meus-dados-2026-11-13.zip",
    );
  });
});

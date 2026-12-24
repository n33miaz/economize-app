// Recusa sem sessão não é sessão encerrada.
//
// Cliente HTTP e stores de verdade, com os interceptors de verdade; só o fio é
// trocado, por um adaptador que recusa tudo com o status pedido.
import { AxiosError } from "axios";
import type { InternalAxiosRequestConfig } from "axios";

import api from "../api";
import { MFA_WRONG_CODE_MESSAGE, useAuthStore } from "../../store/authStore";
import { useToastStore } from "../../store/toastStore";

const realAdapter = api.defaults.adapter;
const realShowToast = useToastStore.getState().showToast;
const realLogout = useAuthStore.getState().logout;

const showToast = jest.fn();
const logout = jest.fn(() => realLogout());
let status = 401;

async function refuse(config: InternalAxiosRequestConfig): Promise<never> {
  throw new AxiosError(String(status), "ERR_BAD_REQUEST", config, null, {
    status,
    statusText: "",
    data: { detail: "recusado" },
    headers: {},
    config,
  });
}

beforeEach(() => {
  status = 401;
  showToast.mockClear();
  logout.mockClear();
  api.defaults.adapter = refuse;
  useToastStore.setState({ showToast });
  useAuthStore.setState({ token: null, userName: null, error: null, logout });
});

afterAll(() => {
  api.defaults.adapter = realAdapter;
  useToastStore.setState({ showToast: realShowToast });
  useAuthStore.setState({ token: null, logout: realLogout });
});

describe("recusa de pedido que saiu SEM sessão", () => {
  it("senha errada: o erro fica no formulário, sem aviso de sessão", async () => {
    await expect(
      useAuthStore.getState().login("ana@casa.dev", "errada"),
    ).rejects.toMatchObject({
      response: { status: 401, data: { detail: "recusado" } },
    });

    expect(useAuthStore.getState().error).toBe("E-mail ou senha incorretos.");
    expect(logout).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("código do segundo fator errado: idem", async () => {
    await expect(
      useAuthStore.getState().submitMfaCode("desafio", "000000"),
    ).rejects.toMatchObject({ response: { status: 401 } });

    expect(useAuthStore.getState().error).toBe(MFA_WRONG_CODE_MESSAGE);
    expect(logout).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("não derruba a sessão aberta enquanto a resposta vinha", async () => {
    api.defaults.adapter = (config) => {
      useAuthStore.setState({ token: "tok" });
      return refuse(config);
    };

    await expect(api.post("/auth/login", {})).rejects.toMatchObject({
      response: { status: 401 },
    });

    expect(useAuthStore.getState().token).toBe("tok");
    expect(logout).not.toHaveBeenCalled();
  });
});

describe("recusa de pedido que saiu COM sessão", () => {
  it.each([401, 403])("%i encerra a sessão e avisa, uma vez", async (code) => {
    status = code;
    useAuthStore.setState({ token: "tok" });

    await expect(api.get("/users/me")).rejects.toMatchObject({
      response: { status: code },
    });

    expect(useAuthStore.getState().token).toBeNull();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      "Sua sessão expirou. Faça login novamente.",
      "warning",
    );
  });

  it("três recusas ao mesmo tempo: uma saída e um aviso", async () => {
    useAuthStore.setState({ token: "tok" });

    const results = await Promise.allSettled([
      api.get("/a"),
      api.get("/b"),
      api.post("/c"),
    ]);

    expect(results.map((r) => r.status)).toEqual(Array(3).fill("rejected"));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it("um pedido que sai logo depois da queda não repete o aviso", async () => {
    useAuthStore.setState({ token: "tok" });

    await expect(api.get("/a")).rejects.toBeDefined();
    await expect(api.get("/b")).rejects.toBeDefined();

    expect(logout).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});

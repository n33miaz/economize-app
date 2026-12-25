import { create } from "zustand";
import api from "../services/api";
import { describeLoadFailure } from "../services/requestFailure";
import { acompanharSessao } from "./sessionReset";

export interface Transaction {
  id: string;
  assetCode: string;
  type: string;
  quantity: number;
  priceAtTransaction: number;
  transactionDate: string;
}

/**
 * Mesma janela do extrato, pela mesma razão e por uma a mais: a Home e a
 * Carteira pedem ESTA lista, cada uma na sua montagem — abrir o app e ir à
 * Carteira eram duas requisições para a mesma resposta.
 */
export const WALLET_CACHE_TTL_MS = 60 * 1000;

interface WalletState {
  transactions: Transaction[];
  isLoading: boolean;
  error: string | null;
  /** `Date.now()` da última lista boa; null = nunca carregou. */
  fetchedAt: number | null;
  fetchTransactions: (force?: boolean) => Promise<void>;
  addTransaction: (
    transaction: Omit<Transaction, "id" | "transactionDate">,
  ) => Promise<void>;
  removeTransaction: (id: string) => Promise<void>;
  /** Fim de sessão: apaga os aportes e a janela de cache. */
  reset: () => void;
}

export const useWalletStore = create<WalletState>((set, get) => ({
  transactions: [],
  isLoading: false,
  error: null,
  fetchedAt: null,

  fetchTransactions: async (force = false) => {
    const { fetchedAt, isLoading } = get();
    if (isLoading) return;
    if (
      !force &&
      fetchedAt !== null &&
      Date.now() - fetchedAt < WALLET_CACHE_TTL_MS
    ) {
      return;
    }
    const naMesmaSessao = acompanharSessao();
    set({ isLoading: true, error: null });
    try {
      const response = await api.get<Transaction[]>("/wallet/transactions");
      // `error: null` no sucesso pela mesma razão do extrato
      set({
        transactions: response.data,
        isLoading: false,
        error: null,
        fetchedAt: Date.now(),
      });
    } catch (error) {
      // Leitura que falhou não vira toast: a tela mostra a frase, e ela diz a
      // causa quando é de transporte (offline, servidor acordando).
      // `fetchedAt` não avança: falha não vale como leitura boa
      const message = describeLoadFailure(error, "Erro ao carregar carteira");
      if (!message) {
        if (naMesmaSessao()) set({ isLoading: false });
        return;
      }
      set({
        error: message,
        isLoading: false,
      });
    }
  },

  addTransaction: async (transaction) => {
    const naMesmaSessao = acompanharSessao();
    set({ isLoading: true, error: null });
    try {
      const response = await api.post<Transaction>(
        "/wallet/transactions",
        transaction,
      );
      set({
        transactions: [response.data, ...get().transactions],
        isLoading: false,
      });
    } catch (error) {
      const message = describeLoadFailure(error, "Erro ao adicionar transação");
      if (!message) {
        if (naMesmaSessao()) set({ isLoading: false });
        throw error;
      }
      set({
        error: message,
        isLoading: false,
      });
      throw error;
    }
  },

  removeTransaction: async (id) => {
    const naMesmaSessao = acompanharSessao();
    set({ isLoading: true, error: null });
    try {
      await api.delete(`/wallet/transactions/${id}`);
      set({
        transactions: get().transactions.filter((t) => t.id !== id),
        isLoading: false,
      });
    } catch (error) {
      const message = describeLoadFailure(error, "Erro ao remover transação");
      if (!message) {
        if (naMesmaSessao()) set({ isLoading: false });
        throw error;
      }
      set({
        error: message,
        isLoading: false,
      });
      throw error;
    }
  },

  // Fim de sessão. Mesma razão do extrato: sem zerar `fetchedAt`, a janela de
  // um minuto entregava a carteira de quem saiu para quem entrou
  reset: () =>
    set({ transactions: [], isLoading: false, error: null, fetchedAt: null }),
}));

import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";

import { saveFileOnDevice } from "../saveFile";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

const original = Platform.OS;
const backup = {
  fileName: "economize-dados-2026-11-13.json",
  mimeType: "application/json",
  text: "{}",
};
const NO_CACHE = "file:///cache/economize-dados-2026-11-13.json";

describe("saveFileOnDevice no iOS: o backup em texto não fica no cache", () => {
  beforeEach(() => {
    Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
    jest.clearAllMocks();
  });
  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      value: original,
      configurable: true,
    });
  });

  it.each(["sharedAction", "dismissedAction"])(
    "apaga o arquivo depois de %s",
    async (action) => {
      jest.spyOn(Share, "share").mockResolvedValue({ action } as never);

      await saveFileOnDevice(backup);

      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(NO_CACHE, {
        idempotent: true,
      });
    },
  );

  it("apaga o arquivo também quando compartilhar falha", async () => {
    jest.spyOn(Share, "share").mockRejectedValue(new Error("falhou"));

    await expect(saveFileOnDevice(backup)).rejects.toThrow("falhou");

    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(NO_CACHE, {
      idempotent: true,
    });
  });
});

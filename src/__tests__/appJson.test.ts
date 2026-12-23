import appJson from "../../app.json";

describe("app.json", () => {
  it("desliga a cópia de segurança do Android", () => {
    // O cache local tem dados financeiros: não pode ir para a nuvem de backup
    expect(
      (appJson.expo.android as { allowBackup?: boolean }).allowBackup,
    ).toBe(false);
  });
});

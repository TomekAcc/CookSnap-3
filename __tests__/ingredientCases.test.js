import { generateContent } from "../src/services/geminiClient";
import { fixIngredientCasesWithGemini, needsCaseFix, qaSystemPromptFor, RECIPE_QA_SYSTEM_PROMPT } from "../src/services/geminiRecipes";

jest.mock("../src/services/geminiClient", () => ({
  ...jest.requireActual("../src/services/geminiClient"),
  generateContent: jest.fn(),
}));

const lines = ["200 g Pierś z kurczaka 🍗", "4 kromki Chleb bezglutenowy 🍞", "2 jajka 🥚"];
const fixedLines = ["200 g piersi z kurczaka 🍗", "4 kromki chleba bezglutenowego 🍞", "2 jajka 🥚"];
const reply = (value) => generateContent.mockResolvedValue({ ok: true, text: JSON.stringify(value) });

describe("case endings of ingredient names (Slavic genitive after a quantity)", () => {
  beforeEach(() => generateContent.mockReset());

  it("applies to the Slavic languages with the genitive and to no other", () => {
    for (const language of ["Polish", "Czech", "Slovak", "Russian", "Ukrainian", "Croatian"]) expect(needsCaseFix(language)).toBe(true);
    for (const language of ["English", "German", "Spanish", "Japanese"]) expect(needsCaseFix(language)).toBe(false);
  });

  it("adds the grammar rule to the editor prompt for Polish only", () => {
    expect(qaSystemPromptFor("Polish")).toMatch(/4 kromki chleba bezglutenowego/);
    expect(qaSystemPromptFor("Polish")).toMatch(/8\. Change nothing else/);
    expect(qaSystemPromptFor("English")).toBe(RECIPE_QA_SYSTEM_PROMPT);
  });

  it("returns the corrected lines when the answer keeps the quantities and emoji", async () => {
    reply(fixedLines);
    expect(await fixIngredientCasesWithGemini(lines, { apiKey: "k", language: "Polish" })).toEqual(fixedLines);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("keeps the original lines when the answer is unusable", async () => {
    for (const bad of [fixedLines.slice(1), ["1 g piersi 🍗", ...fixedLines.slice(1)], [fixedLines[0], "4 kromki chleba bezglutenowego", fixedLines[2]], "oops"]) {
      reply(bad);
      expect(await fixIngredientCasesWithGemini(lines, { apiKey: "k", language: "Polish" })).toEqual(lines);
    }
    generateContent.mockResolvedValue({ ok: false, status: 500, errorText: "x" });
    expect(await fixIngredientCasesWithGemini(lines, { apiKey: "k", language: "Polish" })).toEqual(lines);
    generateContent.mockRejectedValue(new Error("network"));
    expect(await fixIngredientCasesWithGemini(lines, { apiKey: "k", language: "Polish" })).toEqual(lines);
  });

  it("makes no call for other languages, an empty list or a missing key", async () => {
    expect(await fixIngredientCasesWithGemini(lines, { apiKey: "k", language: "English" })).toEqual(lines);
    expect(await fixIngredientCasesWithGemini([], { apiKey: "k", language: "Polish" })).toEqual([]);
    expect(await fixIngredientCasesWithGemini(lines, { apiKey: "", language: "Polish" })).toEqual(lines);
    expect(generateContent).not.toHaveBeenCalled();
  });
});

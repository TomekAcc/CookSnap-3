import { generateContent } from "../src/services/geminiClient";
import { SCAN_HEAD_START_MS, SCAN_REQUEST_TIMEOUT_MS, analyzeFridgeImage, analyzePantryImage } from "../src/services/geminiVision";

jest.mock("expo-image-manipulator", () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("../src/services/geminiClient", () => ({
  ...jest.requireActual("../src/services/geminiClient"),
  generateContent: jest.fn(),
}));

// Long enough that compressPhotoForVision treats it as ready-made base64 and skips the image manipulator.
const PHOTO = "A".repeat(600);
const ok = (text) => ({ ok: true, status: 200, text });
const items = JSON.stringify([{ name: "Milk", icon: "🥛" }, { name: "Eggs", icon: "🥚" }]);

describe("analyzeFridgeImage empty answers", () => {
  beforeEach(() => generateContent.mockReset());

  it("tries the next model when the first one answers with an empty list", async () => {
    generateContent.mockResolvedValueOnce(ok("[]")).mockResolvedValueOnce(ok(items));
    const found = await analyzeFridgeImage(PHOTO, "key");
    expect(found.map((i) => i.name)).toEqual(["Milk", "Eggs"]);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("reports an empty fridge only when every model said so", async () => {
    generateContent.mockResolvedValue(ok("[]"));
    expect(await analyzeFridgeImage(PHOTO, "key")).toEqual([]);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("an empty answer still counts when the other model failed outright", async () => {
    generateContent
      .mockResolvedValueOnce({ ok: false, status: 503, errorText: "overloaded" })
      .mockResolvedValueOnce(ok("[]"));
    expect(await analyzeFridgeImage(PHOTO, "key")).toEqual([]);
  });

  it("still throws when every model failed, so the caller can retry and show the error", async () => {
    generateContent.mockResolvedValue({ ok: false, status: 503, errorText: "overloaded" });
    await expect(analyzeFridgeImage(PHOTO, "key")).rejects.toThrow(/503/);
  });

  it("returns items straight away when the first model finds them", async () => {
    generateContent.mockResolvedValueOnce(ok(items));
    expect((await analyzeFridgeImage(PHOTO, "key")).length).toBe(2);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  ["fridge", analyzeFridgeImage, items],
  ["pantry", analyzePantryImage, JSON.stringify([{ name: "Milk", category: "Dry Goods" }, { name: "Eggs", category: "Dry Goods" }])],
])("%s scan on a slow or stuck connection", (_kind, analyze, reply) => {
  const later = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
  const names = (found) => found.map((i) => i.name);
  beforeEach(() => {
    generateContent.mockReset();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it("asks the second model after the head start instead of waiting for the first to time out", async () => {
    generateContent.mockReturnValueOnce(new Promise(() => {})).mockReturnValueOnce(later(SCAN_HEAD_START_MS + 2000, ok(reply)));
    const done = jest.fn();
    analyze(PHOTO, "key").then(done);
    await jest.advanceTimersByTimeAsync(SCAN_HEAD_START_MS - 1);
    expect(generateContent).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(generateContent).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(2000);
    expect(names(done.mock.calls[0][0])).toEqual(["Milk", "Eggs"]);
  });

  it("still uses the first answer when it was only slow", async () => {
    generateContent.mockReturnValueOnce(later(9000, ok(reply))).mockReturnValueOnce(new Promise(() => {}));
    const done = jest.fn();
    analyze(PHOTO, "key").then(done);
    await jest.advanceTimersByTimeAsync(9000);
    expect(names(done.mock.calls[0][0])).toEqual(["Milk", "Eggs"]);
    expect(generateContent.mock.calls[0][0].timeoutMs).toBe(SCAN_REQUEST_TIMEOUT_MS);
  });

  it("moves on at once when the first model fails, and does not ask a second one after a normal answer", async () => {
    generateContent.mockResolvedValueOnce({ ok: false, status: 429, errorText: "" }).mockResolvedValueOnce(ok(reply));
    expect(names(await analyze(PHOTO, "key"))).toEqual(["Milk", "Eggs"]);
    generateContent.mockReset();
    generateContent.mockResolvedValueOnce(ok(reply));
    await analyze(PHOTO, "key");
    await jest.advanceTimersByTimeAsync(30000);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
});

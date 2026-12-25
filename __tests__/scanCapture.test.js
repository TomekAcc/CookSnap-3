import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { ModalProvider, useModalState } from "../src/context/ModalContext";
import { AppProviders } from "../src/context/AppProviders";
import { useScan } from "../src/context/ScanContext";
import { useEntitlements } from "../src/context/EntitlementsContext";
import { FREE_DAILY_FRIDGE_SCANS, FREE_DAILY_PANTRY_SCANS } from "../src/constants/limits";
import { useScanCapture } from "../src/components/scanner/useScanCapture";
import { CONSENT_HANDOFF_MS, SHEET_GONE_MARGIN_MS, useAiConsent } from "../src/context/AiConsentContext";
import { toastStore } from "../src/utils/toastStore";
import { hideToast } from "../src/utils/toast";

jest.mock("expo-camera", () => ({ useCameraPermissions: jest.fn() }));
jest.mock("../src/utils/imagePicker", () => ({ pickImageFromLibrary: jest.fn() }));
jest.mock("../src/services/geminiVision", () => ({
  ...jest.requireActual("../src/services/geminiVision"),
  analyzeFridgeImage: jest.fn(),
  analyzePantryImage: jest.fn(),
}));
jest.setTimeout(30000);
const { useCameraPermissions } = require("expo-camera");
const { pickImageFromLibrary } = require("../src/utils/imagePicker");

const wrapper = ({ children }) => (
  <ModalProvider>
    <AppProviders>{children}</AppProviders>
  </ModalProvider>
);

let onPhoto;
let requestPermission;

async function mount(kind) {
  const utils = renderHook(
    () => ({ cap: useScanCapture(kind, onPhoto), scan: useScan(), ent: useEntitlements(), modal: useModalState() }),
    { wrapper }
  );
  await waitFor(() => expect(utils.result.current.scan).toBeTruthy());
  await act(async () => {});
  return utils;
}

function setPermission(granted, requestResult = { granted: true }) {
  requestPermission = jest.fn().mockResolvedValue(requestResult);
  useCameraPermissions.mockReturnValue([{ granted }, requestPermission]);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem("cooksnap:aiConsent:v1", "true");
  jest.clearAllMocks();
  hideToast();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  onPhoto = jest.fn().mockResolvedValue(undefined);
  setPermission(true);
});
afterEach(() => {
  hideToast();
  console.warn.mockRestore();
});

describe.each([
  ["fridge", { open: (r) => r.scan.cameraOpen, reason: "scan", exhaust: (r) => { for (let i = 0; i < FREE_DAILY_FRIDGE_SCANS; i++) r.ent.registerFridgeScanAttempt(); } }],
  ["pantry", { open: (r) => r.scan.pantryCameraOpen, reason: "pantryScan", exhaust: (r) => { for (let i = 0; i < FREE_DAILY_PANTRY_SCANS; i++) r.ent.registerPantryScanAttempt(); } }],
])("useScanCapture (%s)", (kind, cfg) => {
  describe("openCamera", () => {
    it("opens the camera when permission is already granted", async () => {
      const { result } = await mount(kind);
      await act(() => result.current.cap.openCamera());
      expect(cfg.open(result.current)).toBe(true);
      expect(result.current.cap.camera.open).toBe(true);
      expect(requestPermission).not.toHaveBeenCalled();
    });

    it("asks for permission first, and opens once it is given", async () => {
      setPermission(false, { granted: true });
      const { result } = await mount(kind);
      await act(() => result.current.cap.openCamera());
      expect(requestPermission).toHaveBeenCalledTimes(1);
      expect(cfg.open(result.current)).toBe(true);
    });

    it("stays closed and says so when permission is refused", async () => {
      setPermission(false, { granted: false });
      const { result } = await mount(kind);
      await act(() => result.current.cap.openCamera());
      expect(cfg.open(result.current)).toBe(false);
      expect(toastStore.get()).toMatchObject({ type: "error" });
    });

    it("reports a failing permission request instead of throwing", async () => {
      setPermission(false);
      requestPermission.mockRejectedValue(new Error("native"));
      const { result } = await mount(kind);
      await act(() => result.current.cap.openCamera());
      expect(cfg.open(result.current)).toBe(false);
      expect(toastStore.get()).toMatchObject({ type: "error" });
    });

    it("shows the paywall (right reason) without asking for permission when the free limit is used", async () => {
      setPermission(false);
      const { result } = await mount(kind);
      act(() => cfg.exhaust(result.current));
      await act(() => result.current.cap.openCamera());
      expect(requestPermission).not.toHaveBeenCalled();
      expect(cfg.open(result.current)).toBe(false);
      expect(result.current.modal.proModalOpen).toBe(true);
      expect(result.current.modal.proReason).toBe(cfg.reason);
    });
  });

  describe("shutter", () => {
    const withCamera = async (takePictureAsync) => {
      const utils = await mount(kind);
      await act(() => utils.result.current.cap.openCamera());
      utils.result.current.cap.camera.cameraRef.current = { takePictureAsync };
      return utils;
    };

    it("takes the picture, closes the camera and hands the photo over", async () => {
      const take = jest.fn().mockResolvedValue({ uri: "file://shot.jpg" });
      const { result } = await withCamera(take);
      await act(() => result.current.cap.camera.onCapture());
      expect(take).toHaveBeenCalledWith({ quality: 0.85, imageType: "jpg" });
      expect(cfg.open(result.current)).toBe(false);
      expect(onPhoto).toHaveBeenCalledWith("file://shot.jpg", "camera");
    });

    it("closes the camera and reports a failed capture", async () => {
      const { result } = await withCamera(jest.fn().mockRejectedValue(new Error("boom")));
      await act(() => result.current.cap.camera.onCapture());
      expect(cfg.open(result.current)).toBe(false);
      expect(onPhoto).not.toHaveBeenCalled();
      expect(toastStore.get()).toMatchObject({ type: "error" });
    });

    it("does nothing before the camera view has mounted", async () => {
      const { result } = await mount(kind);
      await act(() => result.current.cap.camera.onCapture());
      expect(onPhoto).not.toHaveBeenCalled();
      expect(toastStore.get()).toBeFalsy();
    });

    it("onClose closes the camera without scanning", async () => {
      const { result } = await mount(kind);
      await act(() => result.current.cap.openCamera());
      act(() => result.current.cap.camera.onClose());
      expect(cfg.open(result.current)).toBe(false);
      expect(onPhoto).not.toHaveBeenCalled();
    });
  });

  describe("pickFromGallery", () => {
    it("hands the chosen photo over", async () => {
      pickImageFromLibrary.mockResolvedValue({ status: "picked", uri: "file://g.jpg" });
      const { result } = await mount(kind);
      await act(() => result.current.cap.pickFromGallery());
      expect(onPhoto).toHaveBeenCalledWith("file://g.jpg", "gallery");
    });

    it("says so when the photo library permission is refused", async () => {
      pickImageFromLibrary.mockResolvedValue({ status: "denied" });
      const { result } = await mount(kind);
      await act(() => result.current.cap.pickFromGallery());
      expect(onPhoto).not.toHaveBeenCalled();
      expect(toastStore.get()).toMatchObject({ type: "error" });
    });

    it("quietly does nothing when the picker is cancelled", async () => {
      pickImageFromLibrary.mockResolvedValue({ status: "canceled" });
      const { result } = await mount(kind);
      await act(() => result.current.cap.pickFromGallery());
      expect(onPhoto).not.toHaveBeenCalled();
      expect(toastStore.get()).toBeFalsy();
    });

    it("reports a picker that throws", async () => {
      pickImageFromLibrary.mockRejectedValue(new Error("native"));
      const { result } = await mount(kind);
      await act(() => result.current.cap.pickFromGallery());
      expect(toastStore.get()).toMatchObject({ type: "error" });
    });

    it("shows the paywall instead of opening the picker when the free limit is used", async () => {
      const { result } = await mount(kind);
      act(() => cfg.exhaust(result.current));
      await act(() => result.current.cap.pickFromGallery());
      expect(pickImageFromLibrary).not.toHaveBeenCalled();
      expect(result.current.modal.proReason).toBe(cfg.reason);
      expect(result.current.modal.proModalOpen).toBe(true);
    });
  });
});

// First install: the consent sheet (a native Modal) is still closing when the answer comes back. iOS drops a camera or photo
// picker presentation started at that moment, so nothing may open until CONSENT_HANDOFF_MS after the answer.
describe.each(["fridge", "pantry"])("useScanCapture (%s): first-time AI consent hand-off", (kind) => {
  async function mountWithoutConsent() {
    await AsyncStorage.removeItem("cooksnap:aiConsent:v1");
    const utils = renderHook(
      () => ({ cap: useScanCapture(kind, onPhoto), scan: useScan(), consent: useAiConsent() }),
      { wrapper }
    );
    await waitFor(() => expect(utils.result.current.scan).toBeTruthy());
    await act(async () => {});
    return utils;
  }
  const flush = () => act(async () => {});
  const advance = (ms) => act(async () => { jest.advanceTimersByTime(ms); });
  afterEach(() => jest.useRealTimers());

  it("opens the camera only CONSENT_HANDOFF_MS after the consent answer", async () => {
    const { result } = await mountWithoutConsent();
    const cameraOpen = () => (kind === "pantry" ? result.current.scan.pantryCameraOpen : result.current.scan.cameraOpen);
    jest.useFakeTimers();
    act(() => { result.current.cap.openCamera(); });
    await flush();
    expect(result.current.consent.consentSheetOpen).toBe(true);
    expect(cameraOpen()).toBe(false);
    await act(async () => result.current.consent.answerAiConsent(true));
    await flush();
    expect(cameraOpen()).toBe(false);
    await advance(CONSENT_HANDOFF_MS - 1);
    expect(cameraOpen()).toBe(false);
    await advance(1);
    expect(cameraOpen()).toBe(true);
  });

  it("opens the photo picker only CONSENT_HANDOFF_MS after the consent answer", async () => {
    pickImageFromLibrary.mockResolvedValue({ status: "canceled" });
    const { result } = await mountWithoutConsent();
    jest.useFakeTimers();
    act(() => { result.current.cap.pickFromGallery(); });
    await flush();
    expect(result.current.consent.consentSheetOpen).toBe(true);
    await act(async () => result.current.consent.answerAiConsent(true));
    await flush();
    expect(pickImageFromLibrary).not.toHaveBeenCalled();
    await advance(CONSENT_HANDOFF_MS - 1);
    expect(pickImageFromLibrary).not.toHaveBeenCalled();
    await advance(1);
    expect(pickImageFromLibrary).toHaveBeenCalledTimes(1);
  });

  it("does not open anything, and does not wait, when the consent is refused", async () => {
    const { result } = await mountWithoutConsent();
    const cameraOpen = () => (kind === "pantry" ? result.current.scan.pantryCameraOpen : result.current.scan.cameraOpen);
    jest.useFakeTimers();
    act(() => { result.current.cap.openCamera(); });
    await flush();
    await act(async () => result.current.consent.answerAiConsent(false));
    await flush();
    await advance(CONSENT_HANDOFF_MS * 2);
    expect(cameraOpen()).toBe(false);
  });

  it("waits for the sheet to be really gone, however long the phone takes to remove it", async () => {
    const { result } = await mountWithoutConsent();
    const cameraOpen = () => (kind === "pantry" ? result.current.scan.pantryCameraOpen : result.current.scan.cameraOpen);
    const sheetUnmounted = result.current.consent.trackConsentSheet(); // what AiConsentSheet does while it is mounted
    jest.useFakeTimers();
    act(() => { result.current.cap.openCamera(); });
    await flush();
    await act(async () => result.current.consent.answerAiConsent(true));
    await advance(CONSENT_HANDOFF_MS + 700); // a slow phone: the old fixed wait would have opened the camera by now
    expect(cameraOpen()).toBe(false);
    act(() => sheetUnmounted());
    await advance(SHEET_GONE_MARGIN_MS - 1);
    expect(cameraOpen()).toBe(false);
    await advance(1);
    expect(cameraOpen()).toBe(true);
  });

  it("still opens if the sheet never reports that it is gone", async () => {
    const { result } = await mountWithoutConsent();
    result.current.consent.trackConsentSheet();
    jest.useFakeTimers();
    act(() => { result.current.cap.openCamera(); });
    await flush();
    await act(async () => result.current.consent.answerAiConsent(true));
    await advance(3000);
    expect(kind === "pantry" ? result.current.scan.pantryCameraOpen : result.current.scan.cameraOpen).toBe(true);
  });

  it("a second tap while the sheet is still closing waits too", async () => {
    pickImageFromLibrary.mockResolvedValue({ status: "canceled" });
    const { result } = await mountWithoutConsent();
    const sheetUnmounted = result.current.consent.trackConsentSheet();
    jest.useFakeTimers();
    act(() => { result.current.cap.openCamera(); });
    await flush();
    await act(async () => result.current.consent.answerAiConsent(true));
    act(() => { result.current.cap.pickFromGallery(); });
    await flush();
    expect(pickImageFromLibrary).not.toHaveBeenCalled();
    act(() => sheetUnmounted());
    await advance(SHEET_GONE_MARGIN_MS);
    expect(pickImageFromLibrary).toHaveBeenCalledTimes(1);
  });

  it("does not wait when the consent was already given", async () => {
    await AsyncStorage.setItem("cooksnap:aiConsent:v1", "true");
    const { result } = await mount(kind);
    jest.useFakeTimers();
    act(() => { result.current.cap.openCamera(); });
    await flush();
    expect(kind === "pantry" ? result.current.scan.pantryCameraOpen : result.current.scan.cameraOpen).toBe(true);
  });
});

// When iOS drops the camera's presentation the state still says "open". A tap must mount a new native Modal, and the X must
// clear the stale state, or the scan buttons stay dead until the app is restarted.
describe.each(["fridge", "pantry"])("useScanCapture (%s): a camera that never appeared", (kind) => {
  it("every tap starts a new camera session, even if the last one is still marked open", async () => {
    const { result } = await mount(kind);
    await act(() => result.current.cap.openCamera());
    const first = result.current.cap.cameraSession;
    expect(result.current.cap.camera.open).toBe(true);
    await act(() => result.current.cap.openCamera());
    expect(result.current.cap.camera.open).toBe(true);
    expect(result.current.cap.cameraSession).toBe(first + 1);
  });

  it("the X on the photo clears a stuck camera", async () => {
    const { result } = await mount(kind);
    await act(() => result.current.cap.openCamera());
    act(() => (kind === "pantry" ? result.current.scan.resetPantryPhoto() : result.current.scan.resetScan()));
    expect(result.current.cap.camera.open).toBe(false);
  });
});

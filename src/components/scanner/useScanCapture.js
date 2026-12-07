import { useRef } from "react";
import { useCameraPermissions } from "expo-camera";
import { useEntitlements } from "../../context/EntitlementsContext";
import { useLanguage } from "../../context/LanguageContext";
import { useModalState } from "../../context/ModalContext";
import { useAiConsent } from "../../context/AiConsentContext";
import { useScan } from "../../context/ScanContext";
import { EXIT_DURATION_MS } from "../../utils/bottomSheet";
import { log } from "../../utils/log";
import { pickImageFromLibrary } from "../../utils/imagePicker";
import { showToast } from "../../utils/toast";

// The AI consent sheet is a native Modal. When it has just been answered it is still closing, and iOS silently drops a
// presentation started in the same moment: the camera Modal never appears and the photo picker's promise never settles
// (the first-install bug of build 7). So after a consent that was asked just now we wait for the sheet's exit animation
// to finish, the same hand-off ScanMoreSheet uses (GALLERY_HANDOFF_MS) before it opens the camera or the picker.
export const CONSENT_HANDOFF_MS = EXIT_DURATION_MS + 150; // a larger margin than ScanMoreSheet's popover gap: slower iPhones need it

/**
 * Everything the fridge and pantry scanners share for getting a photo: the camera
 * permission and open/close state, the shutter, and the gallery picker.
 *
 * `onPhoto(uri, source)` receives the photo ("camera" | "gallery") and starts the scan.
 *
 * Opening the camera or gallery first checks the free daily cap and shows the paywall
 * straight away, so a capped-out user isn't walked through a permission prompt for
 * nothing. It never consumes an allowance itself (that happens inside the scan), so
 * denying a permission or backing out of the camera never burns a scan.
 */
export function useScanCapture(kind, onPhoto) {
  const isPantry = kind === "pantry";
  const { t } = useLanguage();
  const scan = useScan();
  const { canScanFridge, canScanPantry } = useEntitlements();
  const { setProModalOpen, setProReason } = useModalState();
  const { requestAiConsent, aiConsentAccepted } = useAiConsent();

  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);

  const cameraOpen = isPantry ? scan.pantryCameraOpen : scan.cameraOpen;
  const setCameraOpen = isPantry ? scan.setPantryCameraOpen : scan.setCameraOpen;
  const canScan = isPantry ? canScanPantry : canScanFridge;
  const paywallReason = isPantry ? "pantryScan" : "scan";
  const cameraPermissionError = isPantry ? "errors.pantryCameraPermission" : "errors.cameraPermission";

  const showPaywall = () => {
    setProReason?.(paywallReason);
    setProModalOpen?.(true);
  };

  // True when the person agreed (now or before). If the sheet was shown just now, waits for it to finish closing.
  const ensureAiConsent = async () => {
    const askedNow = !aiConsentAccepted;
    if (!(await requestAiConsent())) return false;
    if (askedNow) await new Promise((done) => setTimeout(done, CONSENT_HANDOFF_MS));
    return true;
  };

  const openCamera = async () => {
    if (!canScan) {
      showPaywall();
      return;
    }
    // Before the camera (and its permission prompt): the photo is about to go to the AI.
    if (!(await ensureAiConsent())) return;
    try {
      if (!permission?.granted) {
        const result = await requestPermission();
        if (!result.granted) {
          showToast?.(t(cameraPermissionError), "error");
          return;
        }
      }
      setCameraOpen(true);
    } catch (err) {
      log.warn("[CookSnap] Failed to open camera:", err?.message);
      showToast?.(t("errors.openCameraFailed"), "error");
    }
  };

  const closeCamera = () => setCameraOpen(false);

  const capture = async () => {
    if (!cameraRef.current) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.85, imageType: "jpg" });
      setCameraOpen(false);
      await onPhoto(photo.uri, "camera");
    } catch (err) {
      log.warn("[CookSnap] Failed to capture photo:", err?.message);
      setCameraOpen(false);
      showToast?.(t("errors.capturePhotoFailed"), "error");
    }
  };

  const pickFromGallery = async () => {
    if (!canScan) {
      showPaywall();
      return;
    }
    if (!(await ensureAiConsent())) return;
    try {
      const picked = await pickImageFromLibrary();
      if (picked.status === "denied") {
        showToast?.(t("errors.galleryPermission"), "error");
      } else if (picked.status === "picked") {
        await onPhoto(picked.uri, "gallery");
      }
    } catch (err) {
      log.warn("[CookSnap] Failed to pick photo from gallery:", err?.message);
      showToast?.(t("errors.loadPhotoFailed"), "error");
    }
  };

  return {
    camera: { open: cameraOpen, cameraRef, onClose: closeCamera, onCapture: capture },
    openCamera,
    pickFromGallery,
  };
}

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { STORAGE_KEYS } from "../storage/keys";
import { booleanCodec } from "../storage/codecs";
import { usePersistedState } from "../hooks/usePersistedState";
import { EXIT_DURATION_MS } from "../utils/bottomSheet";

// iOS silently drops a presentation (camera Modal, photo picker) started while another native Modal is still closing.
// The first two fixes waited a fixed time counted from the tap, but the sheet's own exit timer starts only after React
// has rendered the answer, so on a slower phone the wait ran out first and the first scan still did nothing (seen in the
// App Store build). Now the wait is tied to the sheet really being unmounted, plus this margin for the native side.
export const SHEET_GONE_MARGIN_MS = 300;
// Used only when no sheet reported itself as mounted.
export const CONSENT_HANDOFF_MS = EXIT_DURATION_MS + 150;
// Never leave the person waiting for ever if the unmount is somehow not reported.
const SHEET_GONE_TIMEOUT_MS = 3000;

const AiConsentContext = createContext(null);

/**
 * One-time consent before a photo of the person's kitchen is sent to a third-party AI (Apple's guideline
 * 5.1.2(i) expects explicit permission). `requestAiConsent()` resolves true at once when it was already given,
 * otherwise it shows the sheet and resolves with the answer; agreeing is remembered. Nothing is asked for the
 * sample scan, which sends no photo anywhere. The sheet itself is `AiConsentSheet`, mounted once in the app root
 * (this file stays free of UI so the providers can be used in tests without the animation libraries).
 */
export function AiConsentProvider({ children }) {
  const [accepted, setAccepted, hydrated] = usePersistedState(STORAGE_KEYS.aiConsent, {
    initial: false,
    codec: booleanCodec,
  });
  const [open, setOpen] = useState(false);

  // Read inside callbacks that outlive a render.
  const acceptedRef = useRef(accepted);
  acceptedRef.current = accepted;
  const hydratedRef = useRef(hydrated);
  hydratedRef.current = hydrated;
  const hydrationWaiters = useRef([]);
  const pending = useRef(null); // { promise, resolve } while the sheet is up

  // A tap in the first moments after launch must not ask again about something already agreed to.
  useEffect(() => {
    if (!hydrated) return;
    hydrationWaiters.current.splice(0).forEach((wake) => wake());
  }, [hydrated]);

  const requestAiConsent = useCallback(async () => {
    if (!hydratedRef.current) await new Promise((wake) => hydrationWaiters.current.push(wake));
    if (acceptedRef.current) return true;
    if (pending.current) return pending.current.promise;
    let resolve;
    const promise = new Promise((r) => {
      resolve = r;
    });
    pending.current = { promise, resolve };
    setOpen(true);
    return promise;
  }, []);

  // Reported by AiConsentSheet itself: mounted while the native Modal exists, gone when React has removed it.
  const sheetMounted = useRef(false);
  const sheetGoneWaiters = useRef([]);
  const closing = useRef(null); // promise, while a sheet that was just agreed to is still going away
  const trackConsentSheet = useCallback(() => {
    sheetMounted.current = true;
    return () => {
      sheetMounted.current = false;
      sheetGoneWaiters.current.splice(0).forEach((wake) => wake());
    };
  }, []);

  const waitForSheetGone = useCallback(
    () =>
      new Promise((done) => {
        if (!sheetMounted.current) {
          setTimeout(done, CONSENT_HANDOFF_MS);
          return;
        }
        const giveUp = setTimeout(done, SHEET_GONE_TIMEOUT_MS);
        sheetGoneWaiters.current.push(() => {
          clearTimeout(giveUp);
          setTimeout(done, SHEET_GONE_MARGIN_MS);
        });
      }),
    []
  );

  const settle = useCallback(
    (agreed) => {
      if (agreed) {
        acceptedRef.current = true;
        setAccepted(true);
        const gone = waitForSheetGone().then(() => {
          if (closing.current === gone) closing.current = null;
        });
        closing.current = gone;
      }
      setOpen(false);
      const current = pending.current;
      pending.current = null;
      current?.resolve(agreed);
    },
    [setAccepted, waitForSheetGone]
  );

  /**
   * The one to call before opening the camera or the photo picker: true when the person agreed (now or before) AND no
   * consent sheet is still closing, so the next native screen can be presented safely.
   */
  const ensureAiConsent = useCallback(async () => {
    if (!(await requestAiConsent())) return false;
    if (closing.current) await closing.current;
    return true;
  }, [requestAiConsent]);

  // Settings switch: the person takes the consent back, so the next scan asks again.
  const withdrawAiConsent = useCallback(() => {
    acceptedRef.current = false;
    setAccepted(false);
  }, [setAccepted]);

  const value = useMemo(
    () => ({
      aiConsentAccepted: accepted,
      requestAiConsent,
      ensureAiConsent,
      trackConsentSheet,
      consentSheetOpen: open,
      answerAiConsent: settle,
      withdrawAiConsent,
    }),
    [accepted, requestAiConsent, ensureAiConsent, trackConsentSheet, open, settle, withdrawAiConsent]
  );

  return <AiConsentContext.Provider value={value}>{children}</AiConsentContext.Provider>;
}

export function useAiConsent() {
  const ctx = useContext(AiConsentContext);
  if (!ctx) throw new Error("useAiConsent must be used inside AiConsentProvider");
  return ctx;
}

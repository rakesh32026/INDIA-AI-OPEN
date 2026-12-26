import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useWicketAlerts(matchId: string, token: string | null) {
  const supported = typeof window !== "undefined" && "Notification" in window;
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;

    const checkExisting = async () => {
      if (Notification.permission !== "granted") {
        if (!cancelled) setEnabled(false);
        return;
      }
      if ("serviceWorker" in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager?.getSubscription();
          if (!cancelled && sub) {
            setEnabled(true);
            return;
          }
        } catch {
          // ignore
        }
      }
      if (!cancelled) {
        try {
          setEnabled(localStorage.getItem("krikbuzz_wicket_alerts") === "1");
        } catch {
          setEnabled(false);
        }
      }
    };

    void checkExisting();
    return () => {
      cancelled = true;
    };
  }, [supported]);

  const toggle = useCallback(async () => {
    if (!supported) {
      setNotice("Notifications are not supported in this browser.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      if (enabled) {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager?.getSubscription();
          if (sub) {
            const endpoint = sub.endpoint;
            await sub.unsubscribe().catch(() => undefined);
            await api.unsubscribePush(endpoint).catch(() => undefined);
          }
        }
        try {
          localStorage.removeItem("krikbuzz_wicket_alerts");
        } catch {
          // ignore
        }
        setEnabled(false);
        setNotice("Wicket alerts turned off.");
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNotice("Please allow browser notifications to get wicket alerts.");
        setEnabled(false);
        return;
      }

      // Attempt full Web Push subscription via Service Worker + VAPID
      if ("serviceWorker" in navigator && "PushManager" in window) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const { publicKey } = await api.getVapidPublicKey();
          const existing = await reg.pushManager.getSubscription();
          const sub =
            existing ??
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(publicKey),
            }));
          await api.subscribePush(matchId, sub.toJSON(), token);
          setEnabled(true);
          try {
            localStorage.setItem("krikbuzz_wicket_alerts", "1");
          } catch {
            // ignore
          }
          setNotice("Web Push wicket alerts enabled!");
          return;
        } catch {
          // Fall through cleanly to local in-tab Notification API
        }
      }

      setEnabled(true);
      try {
        localStorage.setItem("krikbuzz_wicket_alerts", "1");
      } catch {
        // ignore
      }
      setNotice("Wicket alerts enabled (in-tab notifications).");
    } finally {
      setBusy(false);
    }
  }, [enabled, matchId, supported, token]);

  const notifyLocalWicket = useCallback(
    (title: string, body: string, seq: number) => {
      if (!enabled || !supported || Notification.permission !== "granted") return;
      try {
        // Only show direct Notification if page is active or Push isn't subscribed
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.ready
            .then((reg) => {
              reg.showNotification(title, {
                body,
                icon: "/icons/icon-192.svg",
                tag: `wicket-${matchId}-${seq}`,
              });
            })
            .catch(() => {
              new Notification(title, { body, tag: `wicket-${matchId}-${seq}` });
            });
        } else {
          new Notification(title, { body, tag: `wicket-${matchId}-${seq}` });
        }
      } catch {
        // ignore
      }
    },
    [enabled, matchId, supported],
  );

  return { supported, enabled, busy, notice, toggle, notifyLocalWicket, clearNotice: () => setNotice(null) };
}

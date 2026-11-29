import { initializeApp } from "firebase/app";
import { getMessaging, getToken, isSupported } from "firebase/messaging";

const appId = import.meta.env["VITE_FIREBASE_MESSAGING_APP_ID"] as string | undefined;
const vapidKey = import.meta.env["VITE_FIREBASE_MESSAGING_VAPID_KEY"] as string | undefined;
// Values may be undefined until the Firebase connection is linked; enablePush() guards on that.
const firebaseConfig = {
  apiKey: (import.meta.env["VITE_FIREBASE_MESSAGING_WEB_API_KEY"] ?? "") as string,
  projectId: (import.meta.env["VITE_FIREBASE_MESSAGING_PROJECT_ID"] ?? "") as string,
  appId: appId ?? "",
  messagingSenderId: appId?.split(":")[1] ?? "",
};

export type PushResult =
  | { status: "registered"; token: string }
  | { status: "not-configured" | "unsupported" | "open-in-new-tab" | "denied" };

/** Must be called from a click handler: browsers ignore permission requests without a user gesture. */
export async function enablePush(): Promise<PushResult> {
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId || !appId || !vapidKey || !firebaseConfig.messagingSenderId) {
    return { status: "not-configured" };
  }
  if (!("Notification" in window) || !(await isSupported())) {
    return { status: "unsupported" };
  }
  // Cross-origin iframes may block browser permission prompts; require a standalone tab.
  if (window.top !== window.self) {
    return { status: "open-in-new-tab" };
  }

  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") {
    return { status: "denied" };
  }

  const query = new URLSearchParams(firebaseConfig as Record<string, string>).toString();
  const serviceWorkerRegistration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${query}`);
  const messaging = getMessaging(initializeApp(firebaseConfig));
  const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration });
  return token ? { status: "registered", token } : { status: "denied" };
}

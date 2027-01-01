"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isIosDevice() {
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function InstallAppPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isStandalone, setIsStandalone] = useState(true);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const mobileQuery = window.matchMedia("(max-width: 720px)");
    const updateDeviceType = () => {
      setIsMobile(
        mobileQuery.matches ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      );
    };

    setIsStandalone(standalone);
    setIsIos(isIosDevice());
    updateDeviceType();
    mobileQuery.addEventListener("change", updateDeviceType);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsStandalone(true);
      setInstallEvent(null);
      setShowIosHelp(false);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      mobileQuery.removeEventListener("change", updateDeviceType);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  if (isStandalone || dismissed || (!installEvent && !isIos)) return null;
  if (!isMobile && !installEvent) return null;

  async function installApp() {
    if (installEvent) {
      try {
        await installEvent.prompt();
        await installEvent.userChoice;
      } finally {
        setInstallEvent(null);
      }
      return;
    }
    setShowIosHelp((visible) => !visible);
  }

  return (
    <aside
      className={"install-app-prompt " + (isMobile ? "is-mobile" : "is-desktop")}
      aria-label="Install Incluna"
    >
      <button
        className="install-app-dismiss"
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss install prompt"
        title="Dismiss"
      >
        ×
      </button>
      <div className="install-app-copy">
        <strong>
          {isMobile ? "Get Incluna on your phone" : "Install Incluna on your desktop"}
        </strong>
        <span>
          {isMobile
            ? "Add Incluna to your home screen for an app-like experience."
            : "Install Incluna for quick access from your desktop."}
        </span>
        {showIosHelp && (
          <span className="install-app-help">
            In Safari, tap Share, then choose “Add to Home Screen”.
          </span>
        )}
      </div>
      <button type="button" className="install-app-action" onClick={installApp}>
        {installEvent ? "Install app" : showIosHelp ? "Hide instructions" : "How to install"}
      </button>
    </aside>
  );
}

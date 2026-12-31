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
  const [isStandalone, setIsStandalone] = useState(true);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    setIsStandalone(standalone);
    setIsIos(isIosDevice());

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
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  if (isStandalone || dismissed || (!installEvent && !isIos)) return null;

  async function installApp() {
    if (installEvent) {
      try {
        await installEvent.prompt();
        await installEvent.userChoice;
      } finally {
        // The browser prompt event can only be used once, even when dismissed.
        setInstallEvent(null);
      }
      return;
    }

    setShowIosHelp((visible) => !visible);
  }

  return (
    <aside className="install-app-prompt" aria-label="Install Incluna">\n      <button type="button" className="install-app-dismiss" onClick={() => setDismissed(true)} aria-label="Dismiss install prompt">×</button>
      <div className="install-app-copy">
        <strong>Tenha o Incluna no seu celular</strong>
        <span>Adicione à tela inicial para abrir como um aplicativo.</span>
        {showIosHelp && (
          <span className="install-app-help">
            No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.
          </span>
        )}
      </div>
      <button type="button" onClick={installApp}>
        {installEvent ? "Instalar" : showIosHelp ? "Fechar" : "Como instalar"}
      </button>
    </aside>
  );
}

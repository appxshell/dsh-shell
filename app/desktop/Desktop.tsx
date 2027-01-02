// The app as a program of a desktop: its window, its icon in the menu bar or tray, and how it ends.

import { cleanup, effect, type JSX, platform, signal } from "nsh";
import { Application, Tray, Window } from "nsh/desktop";
import { t } from "nsh/i18n";
import { AlertDialog } from "xshell-ui";

import { isHost, type ThisComputer } from "../computers/this-computer";
import { shortStatus } from "../setup/status";
import { trayOf } from "./tray";
import { followWork } from "./work";

type DesktopProps = {
  computer: ThisComputer;
  /** Lets go of the host, and with it of the dsh that it holds, which would go on without it. */
  leave: () => Promise<void>;
  children: JSX.Element;
};

export function Desktop(props: DesktopProps) {
  const host = () => (props.computer.state === "host" ? props.computer.host : undefined);
  const work = followWork(host);
  const asking = signal(false);

  const show = () => Window.get("main")?.focus();
  const end = async () => {
    try {
      await props.leave();
    } finally {
      Application.quit();
    }
  };
  const quit = async () => {
    if (work.underWay()) {
      asking.set(true);
      show();
    } else {
      await end();
    }
  };
  const stay = () => {
    asking.set(false);
    Application.cancelQuitRequest();
  };
  const close = () => {
    // Others use the host while nobody looks at it. Without one, macOS still keeps an app in the Dock, and elsewhere it ends
    // with its window.
    if (isHost(props.computer) || platform.os === "macos") Window.get("main")?.hide();
    else void end();
  };

  Application.on("quitRequest", quit);
  // Opened again while it runs, or from the Dock.
  Application.on("reopen", show);
  effect(() => {
    const options = {
      ready: host()?.status().state === "ready",
      status: shortStatus(props.computer),
      waiting: work.waiting(),
      onOpen: show,
      onQuit: () => void quit(),
    };
    Tray.set(isHost(props.computer) ? trayOf(options) : null);
  });
  cleanup(() => Tray.set(null));

  return (
    <Window id="main" restoreBounds closeOnPress={false} onClosePress={close}>
      {props.children}
      <AlertDialog
        testID="quit-question"
        open={asking()}
        onOpenChange={stay}
        title={t("desktop.quit_question")}
        description={t("desktop.quit_means")}
        confirmLabel={t("desktop.quit_anyway")}
        cancelLabel={t("computers.cancel")}
        destructive
        onConfirm={end}
      />
    </Window>
  );
}

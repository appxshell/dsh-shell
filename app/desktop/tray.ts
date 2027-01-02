// The app's icon in the menu bar or tray: whether this computer is ready, and how much waits for the person.

import { platform } from "nsh";
import type { TrayOptions } from "nsh/desktop";
import { t } from "nsh/i18n";

import markOff from "./tray-off.svg";
import tileOff from "./tray-tile-off.png";
import tile from "./tray-tile.png";
import mark from "./tray.svg";

// macOS and Windows draw an SVG's shape in the colour of their bar. On Linux nothing tells that colour, and GNOME's bar is dark
// in a light theme too, so there it is a picture with a ground of its own.
const ICONS = platform.os === "linux" ? { ready: tile, off: tileOff } : { ready: mark, off: markOff };

type TrayProps = { ready: boolean; status: string; waiting: number; onOpen: () => void; onQuit: () => void };

export function trayOf({ ready, status, waiting, onOpen, onQuit }: TrayProps): TrayOptions {
  return {
    icon: ready ? ICONS.ready : ICONS.off,
    tooltip: `DSH Shell · ${status}`,
    // Beside the icon, where the bar has room for it.
    title: waiting > 0 ? [{ text: String(waiting) }] : [],
    menu: [
      { label: status, disabled: true },
      waiting > 0 && { label: t("desktop.waiting", { count: waiting }), onSelect: onOpen },
      { type: "separator" },
      { label: t("desktop.open"), onSelect: onOpen },
      { label: t("desktop.quit"), onSelect: onQuit },
    ],
    // On macOS a click opens the menu.
    ...(platform.os !== "macos" && { onClick: onOpen }),
  };
}

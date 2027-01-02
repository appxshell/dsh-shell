import { mount, platform } from "nsh";
import { Application, Window } from "nsh/desktop";
import { applyTheme } from "xshell-ui";

import { leave } from "./computers/this-computer";
import { CAN_HOST } from "./connection/here";
import { Home, start } from "./home/Home";
import { Pages } from "./home/Pages";

// DSH blue: the product colour, on whichever theme the platform gets.
applyTheme(undefined, {
  accent: { light: "oklch(0.5915 0.2202 269.602)", dark: "oklch(0.6938 0.1604 272.175)" },
});
void start();

if (CAN_HOST) {
  const quit = async () => {
    try {
      await leave();
    } finally {
      Application.quit();
    }
  };
  Application.on("quitRequest", quit);
  // macOS keeps the app in the Dock without a window; elsewhere it ends with its last one.
  if (platform.os !== "macos") {
    Application.setQuitMode("explicit");
    Application.on("lastWindowClosed", quit);
  }
}

mount(() => (
  <Window id="main">
    <Pages home={Home} />
  </Window>
));

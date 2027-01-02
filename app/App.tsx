import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { applyTheme } from "xshell-ui";

import { leave, thisComputer } from "./computers/this-computer";
import { CAN_HOST } from "./connection/here";
import { Desktop } from "./desktop/Desktop";
import { Home, start } from "./home/Home";
import { Pages } from "./home/Pages";

// DSH blue: the product colour, on whichever theme the platform gets.
applyTheme(undefined, {
  accent: { light: "oklch(0.5915 0.2202 269.602)", dark: "oklch(0.6938 0.1604 272.175)" },
});
void start();

mount(() => (
  <If
    when={CAN_HOST}
    else={
      <Window id="main">
        <Pages home={Home} />
      </Window>
    }
  >
    <Desktop computer={thisComputer()} leave={leave}>
      <Pages home={Home} />
    </Desktop>
  </If>
));

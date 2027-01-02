import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { applyTheme } from "xshell-ui";

import { Home, start } from "./home/Home";

// DSH blue: the product colour, on whichever theme the platform gets.
applyTheme(undefined, {
  accent: { light: "oklch(0.5915 0.2202 269.602)", dark: "oklch(0.6938 0.1604 272.175)" },
});
void start();

mount(() => <Window id="main">{Home}</Window>);

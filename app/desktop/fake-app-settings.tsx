// The app's settings on a computer whose host is this app, for the tests of `AppSettings`.

import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { AppSettings } from "./AppSettings";

mount(() => (
  <Window id="main">
    <AppSettings staysOpen />
  </Window>
));

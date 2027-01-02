// A computer for the app's own tests and pictures: whatever host a test plays, there and in order.

import type { Connection } from "../connection/index";
import type { Computer } from "./computer";

export const computerWith = (connection: Connection): Computer => ({
  id: "fake",
  name: () => "Home computer",
  state: () => ({ text: "Ready", well: true }),
  connection,
});

// What there is room for in the window. One that is narrow is laid out as on a phone.

import { type Edges, keyboardFrame, windowSize } from "nsh";

import { depth } from "./places";

const SIDEBAR_FROM = 720;
const PANEL_FROM = 1080;

/** All are tracked where they are read. */
export const hasSidebar = () => windowSize().width >= SIDEBAR_FROM;
export const hasPanel = () => windowSize().width >= PANEL_FROM;
/** The tabs make room for the keyboard, and for a page that has a way back. */
export const hasTabs = () => !hasSidebar() && depth() === 0 && keyboardFrame().height === 0;

/** What the foot of a page keeps clear of: nothing when the tabs or the keyboard are below it. */
export const footInset = ({ bottom }: Edges) => (hasTabs() || keyboardFrame().height > 0 ? 0 : bottom);

/** As wide as is comfortable to read, in the middle. */
export const COLUMN = "w-full max-w-180 self-center";

// The app's own pictures for its places, which ui.xshell has none for, on the same 24 by 24 grid.

import type { IconPrimitive } from "xshell-ui";

type Drawing = readonly IconPrimitive[];

export const CHAT: Drawing = [
  ["path", "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"],
];
export const TASKS: Drawing = [
  ["path", "m3 6 1.5 1.5L7.5 4.5"],
  ["path", "m3 13 1.5 1.5 3-3"],
  ["path", "M11.5 6H21"],
  ["path", "M11.5 13H21"],
  ["path", "M4 20h17"],
];
export const SPACES: Drawing = [
  ["rect", 3, 3, 7.5, 7.5, 2],
  ["rect", 13.5, 3, 7.5, 7.5, 2],
  ["rect", 3, 13.5, 7.5, 7.5, 2],
  ["rect", 13.5, 13.5, 7.5, 7.5, 2],
];
export const DELIVERABLES: Drawing = [
  ["path", "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"],
  ["path", "M14 3v5h5"],
  ["path", "M9 13h6"],
  ["path", "M9 17h4"],
];
export const BOTS: Drawing = [
  ["rect", 4, 8, 16, 11, 3],
  ["path", "M12 8V4"],
  ["path", "M9 12.5v2"],
  ["path", "M15 12.5v2"],
  ["path", "M2 12.5v2"],
  ["path", "M22 12.5v2"],
];
export const PANEL: Drawing = [
  ["rect", 3, 4, 18, 16, 2],
  ["path", "M15 4v16"],
];

/** The same for a part of the system that draws the picture itself and gives it its color. */
export function svgOf(drawing: Drawing): string {
  const shapes = drawing.map((shape) => {
    if (shape[0] === "path") return `<path d="${shape[1]}"/>`;
    if (shape[0] === "circle") return `<circle cx="${shape[1]}" cy="${shape[2]}" r="${shape[3]}"/>`;
    const [, x, y, width, height, radius = 0] = shape;
    return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}"/>`;
  });
  const stroke = 'fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${stroke}>${shapes.join("")}</svg>`;
}

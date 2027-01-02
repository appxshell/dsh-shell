// What a file is, by its name: the kind that the person knows it as, and how the app shows it.

export type Kind = "document" | "page" | "sheet" | "image" | "file";

export type Look =
  /** The app reads the file and shows what it says. */
  | { as: "markdown" }
  | { as: "text" }
  | { as: "image"; type: string }
  /** A page of the web, which the system's browser engine shows. */
  | { as: "web" }
  /** The host makes a picture of each page. */
  | { as: "pages" }
  /** It can only be saved. */
  | { as: "nothing" };

const MARKDOWN = { as: "markdown" } as const;
const TEXT = { as: "text" } as const;
const WEB = { as: "web" } as const;
const PAGES = { as: "pages" } as const;

const FILES: Record<string, [Kind, Look]> = {
  md: ["document", MARKDOWN],
  markdown: ["document", MARKDOWN],
  txt: ["document", TEXT],
  doc: ["document", PAGES],
  docx: ["document", PAGES],
  odt: ["document", PAGES],
  pdf: ["document", PAGES],
  odp: ["document", PAGES],
  ppt: ["document", PAGES],
  pptx: ["document", PAGES],
  html: ["page", WEB],
  htm: ["page", WEB],
  ods: ["sheet", PAGES],
  xls: ["sheet", PAGES],
  xlsx: ["sheet", PAGES],
  csv: ["sheet", TEXT],
  tsv: ["sheet", TEXT],
  png: ["image", { as: "image", type: "image/png" }],
  jpg: ["image", { as: "image", type: "image/jpeg" }],
  jpeg: ["image", { as: "image", type: "image/jpeg" }],
  gif: ["image", { as: "image", type: "image/gif" }],
  webp: ["image", { as: "image", type: "image/webp" }],
  svg: ["image", { as: "image", type: "image/svg+xml" }],
  json: ["file", TEXT],
  log: ["file", TEXT],
  xml: ["file", TEXT],
  yaml: ["file", TEXT],
  yml: ["file", TEXT],
};

const OTHER: [Kind, Look] = ["file", { as: "nothing" }];

const of = (name: string) => FILES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? OTHER;

export const kindOf = (name: string): Kind => of(name)[0];
export const lookOf = (name: string): Look => of(name)[1];

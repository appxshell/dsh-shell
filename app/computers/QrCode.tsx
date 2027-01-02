// A QR code that another device scans. Black on white in either appearance: many scanners read no inverted code.

import { Canvas, cleanup, effect, Path2D, signal } from "nsh";
import { generate, type QrMatrix } from "nsh-qr-code";

/** The empty border a scanner needs, in modules. */
const QUIET = 4;

export function QrCode(props: { text: string; accessibilityLabel: string; class?: string }) {
  const matrix = signal<QrMatrix | null>(null);
  effect(() => {
    let current = true;
    cleanup(() => {
      current = false;
    });
    void generate(props.text, { ecLevel: "medium" }).then((made) => {
      if (current) matrix.set(made);
    });
  });
  return (
    <Canvas
      testID="qr-code"
      class={props.class}
      role="image"
      accessibilityLabel={props.accessibilityLabel}
      draw={(cx, size) => {
        cx.fillStyle = "white";
        cx.fillRect(0, 0, size.width, size.height);
        const code = matrix();
        if (!code) return;
        const modules = code.size + 2 * QUIET;
        cx.scale(size.width / modules, size.height / modules);
        cx.fillStyle = "black";
        // eslint-disable-next-line unicorn/no-array-fill-with-reference-type -- a canvas, not an array
        cx.fill(new Path2D(outline(code)));
      }}
    />
  );
}

/** The dark modules as one path, a rectangle for each run in a row, so that no seams show between them. */
function outline({ size, modules }: QrMatrix): string {
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const start = x;
      while (x < size && modules[y * size + x]) x++;
      if (x > start) path += `M${start + QUIET} ${y + QUIET}h${x - start}v1h${start - x}z`;
    }
  }
  return path;
}

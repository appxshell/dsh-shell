import { Camera, type Frame as Picture, memoryBackend, type MemoryCamera } from "nsh-camera";
import { type Frame, generate } from "nsh-qr-code";
import { expect, test } from "nsh/test";

import { asBitmap, NoCamera, scan } from "./scanning";

const CODE = "link1aaaqeayeaudaocajbifqydiob4adw2rhxthlnjbnmkr2rubkn4gxgzjscv3r3ysduy5masfbrnm5ukia";
const RESOLUTION = { width: 1920, height: 1080 };

/** What a camera sees: a code, eight pixels a module, on a white wall. Without a text, only the wall. */
async function pictureOf(text?: string): Promise<Picture> {
  const data = new Uint8Array(RESOLUTION.width * RESOLUTION.height * 4).fill(255);
  if (text !== undefined) {
    const { size, modules } = await generate(text, { ecLevel: "medium" });
    for (let y = 0; y < size * 8; y++) {
      for (let x = 0; x < size * 8; x++) {
        if (!modules[Math.floor(y / 8) * size + Math.floor(x / 8)]) continue;
        const at = ((y + 100) * RESOLUTION.width + x + 100) * 4;
        data.fill(0, at, at + 3);
      }
    }
  }
  return { data, resolution: RESOLUTION, orientation: "portrait-up" };
}

function cameraThatSees(pictures: Picture[]) {
  const backend = memoryBackend({ devices: [{ id: "back", name: "Back", position: "back" }] });
  backend.queueFrames(pictures);
  return backend;
}

test("a scan shows what the camera sees until it has read a code, and lets go of the camera", async () => {
  const backend = cameraThatSees([await pictureOf(), await pictureOf(CODE), await pictureOf()]);
  const seen: number[] = [];
  const onPicture = ({ width, height }: Frame) => void seen.push(width, height);
  expect(await scan(onPicture, new AbortController().signal, new Camera({ backend }))).toBe(CODE);
  expect(seen).toEqual([960, 540, 960, 540]);
  expect(backend.closes()).toBe(1);
});

test("a scan that is stopped ends without a code, and lets go of the camera", async () => {
  const backend = cameraThatSees([await pictureOf(CODE)]);
  const stopping = new AbortController();
  expect(await scan(() => stopping.abort(), stopping.signal, new Camera({ backend }))).toBe(null);
  expect(backend.closes()).toBe(1);
});

test("a scan says why there can be none", async () => {
  const reasonWith = (backend: MemoryCamera) =>
    scan(() => {}, new AbortController().signal, new Camera({ backend })).catch((error: unknown) =>
      error instanceof NoCamera ? error.reason : error,
    );
  expect(await reasonWith(memoryBackend())).toBe("none");
  expect(await reasonWith(memoryBackend({ permission: "denied" }))).toBe("denied");
});

test("a picture becomes a file with its rows from the bottom up", async () => {
  const file = await asBitmap({ width: 2, height: 2, luma: new Uint8Array([1, 2, 3, 4]) }).bytes();
  expect(new TextDecoder().decode(file.subarray(0, 2))).toBe("BM");
  expect([...file.subarray(54 + 1024)]).toEqual([3, 4, 0, 0, 1, 2, 0, 0]);
});

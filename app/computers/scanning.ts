// Reading a QR code with the camera. link needs none of this: a pairing code is text, and how it gets here is the app's.

import { Camera, CameraError, type Frame as Picture } from "nsh-camera";
import { rustBackend } from "nsh-camera/rust";
import { asQrError, decodeFrame, type Frame } from "nsh-qr-code";

/** Enough of a picture to read a code from, at a size that keeps up with the camera. */
const LONGEST_SIDE = 960;

/** Why no code can be read here: there is no camera, or the app may not use it. */
export class NoCamera extends Error {
  readonly reason: "none" | "denied";

  constructor(reason: NoCamera["reason"]) {
    super(reason === "none" ? "there is no camera" : "the camera may not be used");
    this.reason = reason;
  }
}

/**
 * Resolves with what the first QR code that the camera sees says, or with `null` once `stop` is aborted. Hands every
 * picture to `onPicture` meanwhile, so that the person can aim. Rejects with `NoCamera` when there is none to use.
 */
export async function scan(
  onPicture: (picture: Frame) => void,
  stop: AbortSignal,
  camera = new Camera({ backend: rustBackend() }),
): Promise<string | null> {
  await ask(camera);
  const cameras = await camera.devices();
  const chosen = cameras.find(({ position }) => position === "back") ?? cameras[0];
  if (!chosen) throw new NoCamera("none");
  if (stop.aborted) return null;
  const device = await camera.open(chosen.id);
  try {
    const preview = await device.startPreview();
    try {
      while (!stop.aborted) {
        // eslint-disable-next-line no-await-in-loop -- the next picture comes after this one
        const picture = inGrey(await preview.nextFrame());
        if (stop.aborted) break;
        onPicture(picture);
        // eslint-disable-next-line no-await-in-loop -- one at a time, so as not to fall behind the camera
        const text = await read(picture);
        if (text !== undefined) return stop.aborted ? null : text;
      }
      return null;
    } finally {
      await preview.close();
    }
  } finally {
    await device.close();
  }
}

async function ask(camera: Camera) {
  try {
    if ((await camera.requestPermission()) === "granted") return;
  } catch (error) {
    if (!(error instanceof CameraError) || !error.code.startsWith("ERR_CAMERA_PERMISSION")) throw error;
  }
  throw new NoCamera("denied");
}

async function read(picture: Frame): Promise<string | undefined> {
  try {
    return (await decodeFrame(picture))[0]?.text;
  } catch (error) {
    // Seen, but blurred or cut off. The next picture may be better.
    if (asQrError(error).code === "ERR_QR_DECODE_FAILED") return undefined;
    throw error;
  }
}

/** The picture in grey, by its green, which weighs the most in it; smaller by whole steps when it is large. */
function inGrey({ data, resolution }: Picture): Frame {
  const step = Math.max(1, Math.ceil(Math.max(resolution.width, resolution.height) / LONGEST_SIDE));
  const width = Math.floor(resolution.width / step);
  const height = Math.floor(resolution.height / step);
  const luma = new Uint8Array(width * height);
  let to = 0;
  for (let y = 0; y < height; y++) {
    let from = y * step * resolution.width * 4 + 1;
    for (let x = 0; x < width; x++, from += step * 4) luma[to++] = data[from] ?? 0;
  }
  return { width, height, luma };
}

/** A grey picture as a BMP file, which an `Image` shows. */
export function asBitmap({ width, height, luma }: Frame): Blob {
  const colors = 54;
  const pixels = colors + 256 * 4;
  const row = Math.ceil(width / 4) * 4;
  const file = new Uint8Array(pixels + row * height);
  const header = new DataView(file.buffer);
  header.setUint16(0, 0x424d);
  header.setUint32(2, file.length, true);
  header.setUint32(10, pixels, true);
  header.setUint32(14, 40, true);
  header.setInt32(18, width, true);
  header.setInt32(22, height, true);
  header.setUint16(26, 1, true);
  header.setUint16(28, 8, true);
  header.setUint32(34, row * height, true);
  for (let grey = 0; grey < 256; grey++) file.fill(grey, colors + grey * 4, colors + grey * 4 + 3);
  // Its rows go from the bottom up.
  for (let y = 0; y < height; y++) file.set(luma.subarray(y * width, (y + 1) * width), pixels + (height - 1 - y) * row);
  return new Blob([file], { type: "image/bmp" });
}

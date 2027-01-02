// The steps that `tools/open.ts` takes in the app's window, from a dsh that has nothing of ours to a first answer. What is
// pressed is what a person sees.

import type { App } from "nsh/test";

/** Dsh starts three times on the way, for the first time ever. */
const WITHIN = { timeout: 120_000 };

export async function wholeWay(app: App): Promise<void> {
  const picture = (name: string) => app.screenshot(`target/pictures/${name}.png`);

  await app.waitFor("id:first-start");
  await picture("1-first-start");
  await app.press("role:button[Use DSH on this computer]");
  await app.waitFor("role:button[Add the plugin]", WITHIN);
  await picture("2-add-plugin");
  await app.press("role:button[Add the plugin]");

  await app.waitFor("id:model-key", WITHIN);
  await app.type("id:model-key", "sk-wrong");
  await app.press("role:button[Save key]");
  await app.waitFor("DeepSeek doesn't take this key. Check that you copied all of it.", WITHIN);
  await picture("3-wrong-key");
  await app.clear("id:model-key");
  await app.type("id:model-key", "sk-made-up-and-good");
  await app.press("role:button[Save key]");
  await app.waitFor("id:setup", { state: "gone", ...WITHIN });
  await picture("4-ready");

  await app.press("Chat");
  await app.type("id:draft", "你好");
  await app.press("role:button[Send]");
  await app.waitFor("你好！有什么想交给我办的？", WITHIN);
  await picture("5-first-answer");
}

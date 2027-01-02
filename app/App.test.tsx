import { type App, expect, open, test } from "nsh/test";

type Stand = {
  start?: () => unknown;
  pair?: (code: string) => unknown;
  host?: () => unknown;
  stop?: () => unknown;
  code?: () => unknown;
};

const PHONE = { platform: "ios" } as const;

/** The app with link and the host played by the test, which has no data folder for the real ones, nor a dsh to start. */
const opened = (options: Parameters<typeof open>[1] = {}, { start = () => null, pair, host, stop, code }: Stand = {}) =>
  open("./App.tsx", {
    ...options,
    modules: {
      "xshell-link-nsh/native": { "Link.start": start, ...(pair && { "Link.pair": pair }) },
      "dsh-host-nsh/native": {
        "Host.start": host ?? (() => null),
        "Host.stop": stop ?? (() => null),
        ...(code && { "Host.codeOfRunning": code }),
      },
    },
  });

/** `dsh-shell` is the host on this computer, which the app pairs with. */
const BESIDES: Stand = {
  host: () => {
    throw Object.assign(new Error("already running"), { code: "ERR_HOST_ALREADY_RUNNING" });
  },
  pair: () => ({ id: "home", name: "Home computer", joined: 0, presence: { state: "connecting" } }),
  code: () => "link1own",
};

const settings = async (app: App) => {
  await app.press("role:button[Settings]");
  await app.waitFor("id:settings-page");
};

for (const platform of ["macos", "windows", "linux"] as const) {
  test(`on ${platform} the app first asks whose dsh to use`, async () => {
    const app = await opened({ platform });
    await app.waitFor("role:button[Use DSH on this computer]");
    expect(app.shows("role:button[Scan the pairing code]")).toBe(false);

    await app.press("role:button[Connect to another computer]");
    await app.waitFor("role:button[Scan the pairing code]");
    // Another look at the first answer costs nothing.
    expect(app.shows("role:button[Use DSH on this computer]")).toBe(true);
  });
}

test("this computer is used until the person stops it", async () => {
  const app = await opened({ platform: "macos" }, BESIDES);
  await app.press("role:button[Use DSH on this computer]");
  await settings(app);
  await app.press("role:button[Remove This computer]");
  await app.press("role:button[Stop using it]");
  await app.waitFor("role:button[Use DSH on this computer]");
  expect(app.shows("id:settings-page")).toBe(false);
});

test("quitting lets go of the host first", async () => {
  let stopped = 0;
  const app = await opened({ platform: "macos", storage: { "use-dsh": "here" } }, { stop: () => stopped++ });
  await app.waitFor("id:finding");
  await app.quitRequest();
  expect(stopped).toBe(1);
});

test("the answer is remembered, and dsh is looked for at once", async () => {
  const app = await opened({ platform: "macos", storage: { "use-dsh": "here" } });
  await app.waitFor("Looking for dsh…");
});

test("where dsh-shell runs, the app pairs with it by itself", async () => {
  const codes: string[] = [];
  const pair = (code: string) => {
    codes.push(code);
    return BESIDES.pair?.(code);
  };
  const app = await opened({ platform: "linux" }, { ...BESIDES, pair });
  await app.press("role:button[Use DSH on this computer]");
  await settings(app);
  await app.waitFor(
    "DSH Shell is already running on this computer, outside this app, and this app is connected to it.",
  );
  expect(codes).toEqual(["link1own"]);
});

test("a host that can't start says why", async () => {
  const host = () => {
    throw new Error("the state folder can be opened by other users");
  };
  const app = await opened({ platform: "macos" }, { host });
  await app.press("role:button[Use DSH on this computer]");
  await app.waitFor("DSH Shell can't use this computer: the state folder can be opened by other users");
});

for (const platform of ["ios", "android"] as const) {
  test(`the app opens on ${platform} and offers to pair with a computer`, async () => {
    const app = await opened({ platform });
    await app.waitFor("DSH Shell");
    await app.waitFor("role:button[Scan the pairing code]");
    await app.waitFor("role:button[Paste the pairing code]");
    await app.waitFor("Built on DeepSeek Harness. Not an official DeepSeek product.");
  });
}

test("a pasted code that didn't work stays, says why, and can be tried again", async () => {
  const codes: string[] = [];
  const pair = (code: string) => {
    codes.push(code);
    if (codes.length === 1) throw new Error("The first went wrong");
    return { id: "home", name: "Home computer", joined: 0, presence: { state: "connecting" } };
  };
  const app = await opened(PHONE, { pair });
  await app.press("role:button[Paste the pairing code]");
  await app.type("label:Pairing code", " link1code ");
  await app.press("role:button[Pair]");
  await app.waitFor("The first went wrong");
  await app.press("role:button[Pair]");
  await app.waitFor("label:Pairing code", { state: "gone" });
  expect(codes).toEqual(["link1code", "link1code"]);
});

test("it speaks the person's language", async () => {
  const app = await opened({ ...PHONE, locale: "zh-CN" });
  await app.waitFor("说出你要办的事，智能体就在你的电脑上办好，把结果交给你。");
  await app.waitFor("role:button[扫描配对码]");
});

test("an app that can't start says so and offers nothing", async () => {
  const start = () => {
    throw new Error("Another host or client is running on this state folder");
  };
  const app = await opened(PHONE, { start });
  await app.waitFor("Another host or client is running on this state folder");
  expect(app.shows("role:button[Scan the pairing code]")).toBe(false);
  expect(app.shows("role:button[Paste the pairing code]")).toBe(false);
});

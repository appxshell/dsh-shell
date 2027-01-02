import { expect, open, test } from "nsh/test";

/** The app's settings with a system that answers as the test says. */
const opened = async (setAtLogin: (wanted: boolean) => void, isAtLogin: () => boolean) => {
  const roles: string[] = [];
  const app = await open("../App.tsx", {
    platform: "macos",
    storage: { "use-dsh": "here" },
    modules: {
      "xshell-link-nsh/native": { "Link.start": () => null },
      "dsh-host-nsh/native": { "Host.start": () => null, "Host.stop": () => null },
      "nsh/desktop": {
        "Application.launchAtLogin": isAtLogin,
        "Application.setLaunchAtLogin": setAtLogin,
        "Menu.perform": (role: string) => roles.push(role),
      },
    },
  });
  return { app, roles };
};

const isOn = (app: { accessibility: (selector: string) => { checked?: string | null } | null }) =>
  app.accessibility("id:at-login")?.checked === "true";

test("the app opens at login only once the person wants it", async () => {
  let on = false;
  const { app } = await opened(
    (wanted) => void (on = wanted),
    () => on,
  );
  await app.waitFor("Open when I log in");
  expect(isOn(app)).toBe(false);
  await app.press("id:at-login");
  expect(on && isOn(app)).toBe(true);
  await app.press("id:at-login");
  expect(on || isOn(app)).toBe(false);
});

test("it says when the system wants to hear it from the person", async () => {
  const { app } = await opened(
    () => {},
    () => false,
  );
  await app.press("id:at-login");
  await app.waitFor(
    "The system wants you to allow it first. Turn on DSH Shell in its settings, under the login items.",
  );
  expect(isOn(app)).toBe(false);
});

test("it says that an app that isn't installed can't", async () => {
  const unavailable = () => {
    throw Object.assign(new Error("unavailable"), { code: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM" });
  };
  const { app } = await opened(unavailable, () => false);
  await app.press("id:at-login");
  await app.waitFor("Only an installed DSH Shell can open by itself.");
});

test("the person can quit from there, as where a desktop shows no tray", async () => {
  const { app, roles } = await opened(
    () => {},
    () => false,
  );
  await app.press("role:button[Quit DSH Shell]");
  expect(roles).toEqual(["quit"]);
});

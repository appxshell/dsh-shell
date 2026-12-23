import { open, test } from "nsh/test";

for (const platform of ["macos", "windows", "linux", "ios", "android", "web"] as const) {
  test(`the app opens on ${platform} and says it isn't connected`, async () => {
    const app = await open("./App.tsx", { platform });
    await app.waitFor("DSH Shell");
    await app.waitFor("Not connected to a server");
  });
}

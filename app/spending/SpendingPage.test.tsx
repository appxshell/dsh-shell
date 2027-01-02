import { expect, open, test } from "nsh/test";

const WIDE = { platform: "macos", width: 1180, height: 780 } as const;

test("the settings have what the last days cost, never as if it were exact", async () => {
  const app = await open("../tasks/fake-tasks.tsx", WIDE);
  await app.press("role:button[Settings]");
  await app.press("About how much DeepSeek's models have cost you");
  await app.waitFor("Day by day");
  const said = app.texts("id:spending").join("");
  expect(said).toContain("Todayabout $0.03The last 7 daysabout $1.03");
  // A model whose price isn't known was used before that, and what is older doesn't count.
  expect(said).toContain("The last 30 daysmore than $1.03");
  expect(said).toContain("12/23/26about $0.0312/20/26about $1.0012/10/26not known");
  expect(said).not.toContain("11/20/26");
});

test("in China it is in yuan", async () => {
  const app = await open("../tasks/fake-tasks.tsx", { ...WIDE, locale: "zh-CN" });
  await app.press("role:button[设置]");
  await app.press("DeepSeek 的模型大约花了你多少钱");
  await app.waitFor("每天");
  expect(app.texts("id:spending").join("")).toContain("今天约 ¥0.20");
});

test("a task says what it has cost", async () => {
  const app = await open("../tasks/fake-tasks.tsx", { platform: "macos", width: 900, height: 700 });
  await app.press("id:task-card >> Night trains");
  await app.waitFor("id:result");
  expect(app.texts("id:task").join("")).toContain("cost: about $0.03");
});

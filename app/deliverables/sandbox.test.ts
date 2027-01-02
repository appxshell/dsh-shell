import { expect, test } from "nsh/test";

import { shutIn } from "./sandbox";

test("a page can't get out of its frame", () => {
  const page = `"></iframe><script>top.out = "&quot;"</script>`;
  const around = shutIn(page);
  const inside = /srcdoc="([^"]*)"><\/iframe>$/.exec(around)?.[1];
  expect(inside?.replaceAll("&quot;", '"').replaceAll("&amp;", "&")).toBe(page);
  expect(around).toContain(`sandbox="allow-scripts allow-forms"`);
});

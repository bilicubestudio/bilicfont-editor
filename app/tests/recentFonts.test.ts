import { test } from "node:test";
import assert from "node:assert/strict";
import { ago, fileName, folderOf, MAX_RECENT, withoutRecent, withRecent, type RecentFont } from "../src/recentFonts.ts";

const f = (path: string, at = 0): RecentFont => ({ path, name: fileName(path), at });

test("a font noted again moves to the front, once, whatever the case or slashes", () => {
  const list = [f("D:\\Fonts\\Masa.sfd"), f("D:\\Fonts\\Bili.sfd")];
  const next = withRecent(list, f("d:/fonts/bili.sfd", 5));
  assert.deepEqual(next.map((x) => x.path), ["d:/fonts/bili.sfd", "D:\\Fonts\\Masa.sfd"]);
});

test("the list keeps only the newest fonts", () => {
  let list: RecentFont[] = [];
  for (let i = 0; i < MAX_RECENT + 3; i++) list = withRecent(list, f(`/f/${i}.sfd`));
  assert.equal(list.length, MAX_RECENT);
  assert.equal(list[0].path, `/f/${MAX_RECENT + 2}.sfd`);
});

test("forgetting a font drops only that one", () => {
  const list = [f("/a.sfd"), f("/b.sfd")];
  assert.deepEqual(withoutRecent(list, "/A.sfd").map((x) => x.path), ["/b.sfd"]);
});

test("names and folders come from the path", () => {
  assert.equal(fileName("D:\\Fonts\\Masa.sfd"), "Masa.sfd");
  assert.equal(folderOf("D:\\Fonts\\Masa.sfd"), "D:\\Fonts");
  assert.equal(folderOf("/home/erry/fonts/a.sfd"), "/home/erry/fonts");
  const long = folderOf(`/${"x".repeat(80)}/end/a.sfd`, 20);
  assert.equal(long.length, 20);
  assert.ok(long.startsWith("…") && long.endsWith("/end"));
});

test("ages read plainly", () => {
  const now = Date.UTC(2027, 0, 10, 12);
  assert.equal(ago(now - 20_000, now), "just now");
  assert.equal(ago(now - 5 * 60_000, now), "5 min ago");
  assert.equal(ago(now - 3 * 3_600_000, now), "3 h ago");
  assert.equal(ago(now - 30 * 3_600_000, now), "yesterday");
  assert.equal(ago(now - 4 * 86_400_000, now), "4 days ago");
  assert.match(ago(now - 30 * 86_400_000, now), /2026/);
});

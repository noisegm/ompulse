import assert from "node:assert/strict";
import { test } from "node:test";
import { file, put, run } from "./tools-bench.mjs";

test("regular files preserve literal filenames, data and read formatting", async (t) => {
  const path = "a $HOME 'quoted'.txt";
  const content = "new\nsecond\n";
  const { l, said } = await run(t, [
    ["read", { path }],
    ["write", { path, content }],
    ["read", { path, from: 2, lines: 1 }],
    ["write", { path: "dir/new.txt", content: "" }],
    ["read", { path: "dir/new.txt" }],
  ], undefined, (l) => put(l, path, "old\n"));
  assert.match(said[0], /old/);
  assert.match(said[1], /wrote/);
  assert.match(said[2], /second/);
  assert.doesNotMatch(said[2], /new\n/);
  assert.equal(file(l, path), content);
  assert.equal(file(l, "dir/new.txt"), "");
  assert.match(said[4], /empty/);
});

// Local generated recordings exercise the same read tool that the model calls.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { shop } from "./shop-bench.mjs";

const installed = ["ffmpeg", "ffprobe"].every(
  (bin) => spawnSync(bin, ["-version"], { stdio: "ignore" }).status === 0,
);

function fixture(t, name, source, codec) {
  const s = shop(t);
  execFileSync("ffmpeg", [
    "-nostdin", "-v", "error", "-f", "lavfi", "-i", source,
    ...codec, join(s.src, name),
  ]);
  return async (selector, failure = false) => {
    const path = name + selector;
    const result = await s.raw("tools/call", { name: "read", arguments: { path } });
    const [picture, caption] = result.content;
    if (failure) {
      assert.equal(result.isError, true, path);
      assert.match(picture.text, /ascending|timestamp/);
      return;
    }
    assert.equal(result.isError, false, picture.text);
    assert.equal(picture.mimeType, "image/png");
    assert.ok(caption.text.endsWith(path), caption.text);
    const data = Buffer.from(picture.data, "base64");
    assert.equal(data.toString("ascii", 1, 4), "PNG");
    return data;
  };
}

test("read distinguishes frame indices, timestamps and video ranges", { skip: !installed }, async (t) => {
  const read = fixture(t, "demo.mp4", "testsrc2=size=128x96:rate=10:duration=2", ["-c:v", "mpeg4"]);
  const frame = await read(":5");
  for (const selector of [":f5", ":FRAME5", ":0:00.5", ":0.5", ":0h0m0.5s"]) {
    assert.deepEqual(await read(selector), frame, selector);
  }
  assert.notDeepEqual(await read(":1s"), await read(":1"));
  for (const selector of ["", ":0s-1", ":0:01-2s"]) {
    const grid = await read(selector);
    assert.equal(grid.readUInt32BE(16), 960);
    assert.equal(grid.readUInt32BE(20), 480);
  }
  for (const selector of [":1-1", ":0:66", ":f-1", ":1s2m", ":1.", ":frame"]) await read(selector, true);
});

test("read clips an AIFF waveform with integer, clock and unit endpoints", { skip: !installed }, async (t) => {
  const read = fixture(t, "tone.AIFF", "sine=frequency=440:duration=2", ["-c:a", "pcm_s16be"]);
  const clip = await read(":0-1");
  assert.deepEqual(clip, await read(":0:00-1s"));
  assert.notDeepEqual(clip, await read(""));
  await read(":1-0", true);
  await read(":f5", true);
});

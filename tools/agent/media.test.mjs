// Local generated recordings exercise the same read tool that the model calls.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { shop } from "./shop-bench.mjs";

const installed = ["ffmpeg", "ffprobe"].every(
  (bin) => spawnSync(bin, ["-version"], { stdio: "ignore" }).status === 0,
);

function record(s, name, source, codec) {
  execFileSync("ffmpeg", [
    "-nostdin", "-v", "error", "-f", "lavfi", "-i", source,
    ...codec, join(s.src, name),
  ]);
}

function fixture(t, name, source, codec) {
  const s = shop(t);
  record(s, name, source, codec);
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

test("transcript clips audio or video inside the read sandbox and removes the WAV", { skip: !installed }, async (t) => {
  const transcribe = [
    'test "$AGENT_INSIDE" = 1 && test "$LANGUAGE" = en || exit 2',
    'ffprobe -v error -show_entries stream=sample_rate,channels,duration -of csv=p=0 "$FILE" || exit 3',
    'echo "offset=$OFFSET"',
  ].join("\n");
  const s = shop(t, [], { AGENT_OVERLAY: JSON.stringify({ voice: { transcribe, language: "en" } }) });
  record(s, "talk.wav", "sine=frequency=440:duration=2", ["-c:a", "pcm_s16le"]);
  record(s, "talk.mp4", "sine=frequency=440:duration=2", [
    "-f", "lavfi", "-i", "testsrc2=size=128x96:rate=10:duration=2", "-c:v", "mpeg4", "-c:a", "aac",
  ]);
  for (const path of ["talk.wav:transcript", "talk.wav:0:00.5-1.5s:transcript", "talk.mp4:0.5-1.5:transcript"]) {
    const { bad, text } = await s.call("read", { path });
    assert.equal(bad, false, text);
    const whole = path === "talk.wav:transcript";
    assert.match(text, whole ? /16000,1,2\.000000/ : /16000,1,1\.000000/);
    assert.ok(text.endsWith(whole ? "offset=0" : "offset=0.500000"), text);
  }
  for (const path of ["talk.wav:1-1:transcript", "talk.mp4:f5:transcript", "talk.wav:3-4:transcript"]) {
    const { bad, text } = await s.call("read", { path });
    assert.equal(bad, true, text);
    assert.match(text, /ascending clip|no audio/);
  }
  assert.ok(!readdirSync(join(s.root, "desk/tmp")).some((n) => n.endsWith(".wav")));
});

test("silent media never calls a transcriber and project settings cannot supply one", { skip: !installed }, async (t) => {
  const s = shop(t);
  record(s, "quiet.wav", "anullsrc=r=16000:cl=mono:d=1", ["-c:a", "pcm_s16le"]);
  record(s, "tone.wav", "sine=frequency=440:duration=1", ["-c:a", "pcm_s16le"]);
  const quiet = await s.call("read", { path: "quiet.wav:transcript" });
  assert.equal(quiet.bad, false, quiet.text);
  assert.equal(quiet.text, "The audio of quiet.wav is silent, so there is nothing to transcribe.");
  mkdirSync(join(s.src, ".agent"), { recursive: true });
  s.put(".agent/config.json", JSON.stringify({ voice: { transcribe: "echo untrusted" } }));
  const tone = await s.call("read", { path: "tone.wav:transcript" });
  assert.equal(tone.bad, true, tone.text);
  assert.match(tone.text, /voice\.transcribe/);
});

// What omp's RPC mode tells a host besides the run itself: the context by its
// parts, helpers at work, loop mode, dictation, and calls no longer wanted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lab } from "./chat-bench.mjs";
import { rpc } from "./rpc-client.mjs";

/** Holds a reply back until it is let go. */
const hold = () => {
  let release;
  const gate = new Promise((done) => (release = done));
  return { release, meanwhile: () => gate };
};
const ready = (c) => c.wait((f) => f.type === "ready");

test("get_context_breakdown counts the prompt and tools before the first request", async (t) => {
  const l = await lab(t, []);
  const c = rpc(t, l);
  await ready(c);
  const b = await c.data("get_context_breakdown");
  const tokens = Object.fromEntries(b.categories.map((x) => [x.id, x.tokens]));
  assert.ok(tokens["system-prompt"] > 0);
  assert.ok(tokens["built-in-tools"] > 0);
  assert.equal(tokens["user-messages"], 0);
  assert.equal(tokens["assistant-messages"], 0);
  assert.equal(b.usedTokens, b.categories.reduce((n, x) => n + x.tokens, 0));
  assert.equal(b.freeTokens, Math.max(0, b.contextWindow - b.usedTokens - b.autoCompactBufferTokens));
  assert.deepEqual(await c.data("get_context_breakdown"), b);
  assert.equal(l.asked.length, 0);
  assert.equal(await c.close(), 0, c.errors());
});

for (const optional of [false, true])
test(`context counts the actual wire schema fragments with the local vocabulary${optional ? " and optional tools" : ""}`, async (t) => {
  const l = await lab(t, [{ say: "done" }]);
  if (optional) {
    // Each call says what it is for, and there is a pad to think in.
    l.env.PI_INTENT_TRACING = "1";
    mkdirSync(l.env.AGENT_CONFIG, { recursive: true });
    writeFileSync(join(l.env.AGENT_CONFIG, "config.json"), JSON.stringify({ chat: { external_thinking: true } }));
  }
  const c = rpc(t, l);
  await ready(c);
  const estimate = await c.data("get_context_breakdown");
  // A byte-only vocabulary makes each UTF-8 byte one token, without any merges.
  const dir = join(l.env.AGENT_CONFIG, "vocab");
  mkdirSync(dir, { recursive: true });
  const bytes = Array.from({ length: 256 }, (_, i) => Buffer.from([i]).toString("base64") + " " + i);
  writeFileSync(join(dir, "o200k_base.tiktoken"), bytes.join("\n") + "\n");
  const exact = await c.data("get_context_breakdown");
  assert.equal(l.asked.length, 0);
  const run = await c.call("prompt", { message: "hello" });
  await c.wait((f) => f.type === "prompt_result" && f.id === run.id);
  const fragments = l.asked[0].body.tools.flatMap(({ function: f }) => [
    f.name, f.description, JSON.stringify(f.parameters),
  ]);
  function toolTokens(b) {
    return b.categories.filter((x) => x.id.endsWith("-tools")).reduce((n, x) => n + x.tokens, 0);
  }
  assert.ok(fragments.length > 0);
  assert.ok(fragments.includes("context"));
  assert.equal(fragments.includes("scratchpad"), optional);
  assert.equal(l.asked[0].body.tools.every((x) => x.function.parameters.properties?.i), optional);
  assert.equal(toolTokens(estimate), fragments.reduce((n, s) => n + Math.ceil(Buffer.byteLength(s) / 4), 0));
  assert.equal(toolTokens(exact), fragments.reduce((n, s) => n + Buffer.byteLength(s), 0));
  assert.equal(await c.close(), 0, c.errors());
});

for (const tracing of ["0", "1"])
test(`a scratchpad offered alone is counted and sent as a valid list, intent ${tracing}`, async (t) => {
  const l = await lab(t, [{ say: "done" }]);
  l.env.PI_INTENT_TRACING = tracing;
  mkdirSync(l.env.AGENT_CONFIG, { recursive: true });
  writeFileSync(join(l.env.AGENT_CONFIG, "config.json"), JSON.stringify({ chat: { external_thinking: true } }));
  const c = rpc(t, l, ["--no-tools"]);
  await ready(c);
  const b = await c.data("get_context_breakdown");
  const run = await c.call("prompt", { message: "hello" });
  await c.wait((f) => f.type === "prompt_result" && f.id === run.id);
  const tools = l.asked[0].body.tools;
  assert.deepEqual(tools.map((x) => x.function.name), ["scratchpad"]);
  const { name, description, parameters } = tools[0].function;
  assert.equal(
    b.categories.find((x) => x.id === "built-in-tools").tokens,
    [name, description, JSON.stringify(parameters)].reduce((n, s) => n + Math.ceil(Buffer.byteLength(s) / 4), 0),
  );
  assert.equal(await c.close(), 0, c.errors());
});

test("get_context_breakdown shares the used tokens out by part", async (t) => {
  const l = await lab(t, [{ calls: [["bash", { command: "echo hello" }]] }, { say: "done" }]);
  const c = rpc(t, l);
  await ready(c);
  const run = await c.call("prompt", { message: "say hello" });
  await c.wait((f) => f.type === "prompt_result" && f.id === run.id);
  const b = await c.data("get_context_breakdown");
  assert.deepEqual(
    b.categories.map((x) => x.id),
    [
      "system-prompt",
      "instruction-files",
      "skills",
      "built-in-tools",
      "custom-tools",
      "user-messages",
      "assistant-messages",
      "assistant-thinking",
      "tool-calls",
      "tool-output",
    ],
  );
  const sum = b.categories.reduce((n, x) => n + x.tokens, 0);
  assert.equal(sum, b.usedTokens, JSON.stringify(b));
  assert.ok(b.usedTokens > 0 && b.contextWindow > 0, JSON.stringify(b));
  assert.equal(
    b.freeTokens,
    Math.max(0, b.contextWindow - b.usedTokens - b.autoCompactBufferTokens),
  );
  assert.equal(await c.close(), 0, c.errors());
});

test("an aborted run gives up the host's open tool call", async (t) => {
  const l = await lab(t, [{ calls: [["echo_host", {}]] }, { say: "done" }]);
  const c = rpc(t, l);
  await ready(c);
  await c.data("set_host_tools", {
    tools: [{ name: "echo_host", description: "Echo", parameters: { type: "object" } }],
  });
  await c.call("prompt", { message: "go" });
  const call = await c.wait((f) => f.type === "host_tool_call");
  await c.call("abort");
  const gone = await c.wait((f) => f.type === "host_tool_cancel");
  assert.equal(gone.targetId, call.id);
  assert.notEqual(gone.id, call.id);
  assert.ok(!c.frames.some((f) => f.method === "cancel" && f.targetId === call.id));
  assert.equal(await c.close(), 0, c.errors());
});

test("a helper's progress and messages are told", async (t) => {
  const helper = hold();
  const step = (body) => {
    const rounds = body.messages.filter((m) => m.role === "assistant").length;
    if (!body.messages[1].content.startsWith("go"))
      return rounds === 0
        ? { calls: [["bash", { command: "echo looked" }]] }
        : { say: "found it", meanwhile: helper.meanwhile };
    if (rounds === 0) {
      const tasks = [{ name: "Look", agent: "scout", task: "two" }];
      return { calls: [["task", { context: "Count.", tasks }]] };
    }
    return rounds === 1 ? { calls: [["wait", {}]] } : { say: "All done." };
  };
  const l = await lab(t, Array(12).fill(step));
  const c = rpc(t, l, ["--helpers", "2"]);
  await ready(c);
  await c.data("set_subagent_subscription", { level: "events" });
  const run = await c.call("prompt", { message: "go" });
  const worked = await c.wait(
    (f) => f.type === "subagent_progress" && f.payload.progress.toolCount > 0,
  );
  assert.equal(worked.payload.progress.id, "Look");
  assert.equal(worked.payload.progress.status, "running");
  assert.match(worked.payload.task, /two/);
  assert.equal(worked.payload.progress.recentTools[0].tool, "bash");
  helper.release();
  await c.wait((f) => f.type === "subagent_progress" && f.payload.progress.status === "completed");
  await c.wait((f) => f.type === "prompt_result" && f.id === run.id);
  await c.wait(
    (f) => f.type === "subagent_event" && JSON.stringify(f.payload.event).includes("found it"),
  );
  const said = c.frames.filter((f) => f.type === "subagent_event");
  assert.ok(said.length > 0 && said.every((f) => f.payload.event.type === "message_end"));
  const words = JSON.stringify(said);
  assert.equal(words.split("found it").length, 2, `once: ${words}`);
  assert.equal(await c.close(), 0, c.errors());
});

test("loop mode is told when it starts and when it ends", async (t) => {
  const l = await lab(t, Array(6).fill({ say: "again" }));
  const c = rpc(t, l);
  await ready(c);
  await c.call("prompt", { message: "/loop 2 again" });
  const on = await c.wait((f) => f.type === "loop_updated");
  assert.equal(on.loop.state, "running");
  assert.equal(on.loop.limit.initial, 2);
  await c.wait((f) => f.type === "loop_updated" && f.loop === null);
  assert.equal(l.asked.length, 2);
  assert.equal(await c.close(), 0, c.errors());
});

test("a loop with a condition ends when the condition says so", async (t) => {
  const l = await lab(t, Array(6).fill({ say: "again" }));
  const c = rpc(t, l);
  await ready(c);
  const check = "test -e seen && true || { touch seen; false; }";
  await c.call("prompt", { message: `/loop 5 --until '${check}' again` });
  const on = await c.wait((f) => f.type === "loop_updated");
  assert.deepEqual(on.loop.condition, { command: check, until: true });
  await c.wait((f) => f.type === "loop_updated" && f.loop === null);
  assert.ok(l.asked.length < 5, `${l.asked.length} rounds`);
  assert.equal(await c.close(), 0, c.errors());
});

/** A microphone that gives a tone without end, and an ear that writes words. */
async function heard(t, more = {}) {
  const l = await lab(t, []);
  const bin = join(l.root, "bin");
  mkdirSync(bin);
  const files = {
    mic: `#!/usr/bin/env python3
import sys,math,struct,time
tone=b"".join(struct.pack("<h",int(12000*math.sin(k*0.2))) for k in range(1600))
while True: sys.stdout.buffer.write(tone);sys.stdout.buffer.flush();time.sleep(0.1)
`,
    ear: '#!/bin/sh\necho "Hello there"\n',
  };
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  }
  mkdirSync(join(l.root, "config"), { recursive: true });
  const voice = { record: join(bin, "mic"), transcribe: join(bin, "ear") };
  writeFileSync(join(l.root, "config", "config.json"), JSON.stringify({ voice, ...more }));
  return l;
}

test("dictation gives its state, level and text, and never a prompt", async (t) => {
  const l = await heard(t);
  const c = rpc(t, l);
  await ready(c);
  assert.equal((await c.data("get_state")).dictationAvailable, true);
  assert.deepEqual(await c.data("dictation_stop"), { text: "" });
  assert.equal((await c.call("dictation_start", { captureId: " " })).success, false);
  assert.equal((await c.call("dictation_start", { captureId: "a" })).success, true);
  assert.equal((await c.call("dictation_start", { captureId: "b" })).success, false);
  const level = await c.wait((f) => f.type === "dictation_levels" && f.level > 0.1);
  assert.ok(level.captureId === "a" && level.level < 1);
  await new Promise((done) => {
    setTimeout(done, 1_200);
  });
  const { text } = await c.data("dictation_stop");
  assert.match(text, /Hello there/);
  const own = c.frames.filter((f) => f.captureId === "a");
  const states = own.filter((f) => f.type === "dictation_state").map((f) => f.state);
  assert.deepEqual(states.slice(0, 2), ["starting", "recording"]);
  const ends = own.filter((f) => f.type === "dictation_end");
  assert.deepEqual(
    ends.map((f) => [f.text, f.error]),
    [[text, undefined]],
  );
  assert.equal(own.at(-1).type, "dictation_end");
  assert.equal(l.asked.length, 0);
  assert.equal(await c.close(), 0, c.errors());
});

test("dictation that is off, or has no microphone, says why", async (t) => {
  const off = rpc(t, await heard(t, { stt: { enabled: false } }));
  await ready(off);
  assert.equal((await off.data("get_state")).dictationAvailable, false);
  assert.equal((await off.call("dictation_start", { captureId: "a" })).success, false);
  assert.equal(await off.close(), 0, off.errors());
  const broken = rpc(t, await heard(t, { voice: { record: "echo no such device >&2; exit 1" } }));
  await ready(broken);
  const said = await broken.call("dictation_start", { captureId: "a" });
  assert.equal(said.success, false);
  const end = await broken.wait((f) => f.type === "dictation_end");
  assert.match(end.error, /cannot record/);
  assert.equal(await broken.close(), 0, broken.errors());
});

test("word completion validates UTF-16 offsets and learns feedback", async (t) => {
  const l = await lab(t, []);
  const c = rpc(t, l);
  await ready(c);
  const query = { text: "🩸 stenc", cursor: 8 };
  for (const cursor of [-1, 9, 2.5, "2", null]) {
    const response = await c.call("predict_word", { ...query, cursor });
    assert.equal(response.success, false);
    assert.match(response.error, /UTF-16/);
  }
  const feedback = { ...query, suggestion: "il", accepted: true };
  assert.equal((await c.call("predict_word_feedback", { ...feedback, accepted: "true" })).success, false);
  await c.data("predict_word_feedback", feedback);
  assert.equal((await c.data("predict_word", query)).suffix, "il");
  assert.equal((await c.data("predict_word", { ...query, cursor: 6 })).suffix, null);
  await c.data("predict_word_feedback", { ...feedback, accepted: false });
  assert.equal((await c.data("predict_word", query)).suffix, null);
  assert.equal(await c.close(), 0);
});

test("abort_retry cancels an actual pending retry without issuing a second request", async (t) => {
  const { existsSync, readdirSync } = await import("node:fs");
  const l = await lab(t, [{ status: 500 }, { say: "unexpected retry" }]);
  mkdirSync(l.env.AGENT_CONFIG, { recursive: true });
  writeFileSync(join(l.env.AGENT_CONFIG, "config.json"), JSON.stringify({ retry: { baseDelayMs: 5000 } }));
  const c = rpc(t, l);
  await ready(c);
  const run = await c.call("prompt", { message: "try once" });
  const state = l.env.AGENT_STATE;
  const waiting = () => existsSync(state) && readdirSync(state).some(
    (name) => existsSync(join(state, name, "retry.pending")),
  );
  for (let i = 0; i < 500 && !waiting(); i++) await new Promise((done) => setTimeout(done, 20));
  assert.ok(waiting(), "the server should be in retry backoff");
  await c.data("abort_retry");
  await c.wait((f) => f.type === "prompt_result" && f.id === run.id);
  assert.equal(l.asked.length, 1);
  assert.equal(await c.close(), 0);
});

// `display.shellVisualization`, through a real terminal.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { lab } from "./chat-bench.mjs";

const usual = "echo one\nfalse";

// Only bash 5 or later tells its commands, and a Mac's /bin/bash is 3.2: the one
// of AGENT_TEST_BASH, else the first on PATH, from Homebrew or in the Nix store.
function newer() {
  const store = existsSync("/nix/store") ? readdirSync("/nix/store") : [];
  const shellPath =
    process.env.AGENT_TEST_BASH ||
    [
      "/bin/bash",
      ...process.env.PATH.split(":").map((folder) => join(folder, "bash")),
      "/opt/homebrew/bin/bash",
      "/usr/local/bin/bash",
      ...store.filter((n) => /-bash(-interactive)?-5\./.test(n)).map((n) => `/nix/store/${n}/bin/bash`),
    ].find((path) => {
      const said = spawnSync(path, ["--norc", "-c", "echo $BASH_VERSINFO"], { encoding: "utf8" });
      return Number(said.stdout) >= 5;
    });
  assert.ok(shellPath, "this test takes bash 5 or later: name one in AGENT_TEST_BASH");
  return { shellPath: { shellPath } };
}

async function ran(t, shellVisualization, command = usual, more = {}, typed = []) {
  const l = await lab(t, [{ calls: [["bash", { command }]] }, { say: "ok" }]);
  mkdirSync(join(l.root, "config"), { recursive: true });
  writeFileSync(
    join(l.root, "config", "config.json"),
    JSON.stringify({
      display: { shellVisualization },
      ...(process.env.AGENT_TEST_BASH && { shellPath: { shellPath: process.env.AGENT_TEST_BASH } }),
      ...more,
    }),
  );
  const r = await l.type([["› ", "try\r"], ...typed, ["ok", "\x04", 1.2]], "--yolo");
  assert.equal(r.code, 0, r.err + r.out);
  const told = l.asked[1].body.messages.find((m) => m.role === "tool").content;
  return { out: r.out, told };
}

test("a command is drawn as at a prompt, with how it went", async (t) => {
  const drawn = (await ran(t, true)).out;
  assert.match(drawn, /\$\S* echo one\r\n[^\r]*\$\S* false\r\n/);
  assert.match(drawn, /✗ failed[^\r]*line/);
  assert.doesNotMatch((await ran(t, false)).out, /✗ failed/);
});

const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("each command is shown with how it ended, and what the model reads is unchanged", async (t) => {
  const command = [
    "f() { false; echo in-f; return 3; }",
    "f",
    'echo "$?"',
    "set -x",
    "echo last >/dev/null",
    "set +x",
    "true | false",
    "echo $_",
    "set -eu",
    "g() { :; }; g",
  ].join("\n");
  const shell = newer();
  const off = await ran(t, false, command, shell);
  const on = await ran(t, true, command, shell, [["ok", "/replay\r", 1]]);
  assert.equal(on.told, off.told);
  const steps = plain(on.out);
  assert.match(
    steps,
    /✗ 3 f \d+ms\r\n {4}✗ 1 false \d+ms\r\n {4}✓ echo in-f \d+ms\r\n {4}✗ 3 return 3/,
  );
  assert.match(steps, /✓ echo "\$\?" \d+ms/);
  assert.equal(steps.match(/✓ set -x \d+ms/g)?.length, 2, steps);
  assert.doesNotMatch(steps, /__trace|__shell_end|trap |eval "\$1"/);
  assert.doesNotMatch(on.told, /unexpected EOF/);
});

test("a shell that cannot tell its commands is named once", async (t) => {
  const r = await ran(t, true, "echo one", { shellPath: { shellPath: "/bin/sh" } });
  assert.match(r.out, /that takes bash 5 or later/);
});

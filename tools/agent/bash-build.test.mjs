// `agent bash` where only an old bash is on PATH. It fetches bash's source from
// ftp.gnu.org and builds it, so it runs only when AGENT_TEST_BUILD_BASH is set.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { BIN } from "./chat-bench.mjs";

// A Mac keeps its shell, mkdir, cp and rm outside /usr/bin.
const FOLDERS =
  process.platform === "darwin" ? ["/usr/bin", "/bin", "/usr/sbin", "/sbin"] : ["/usr/bin"];
const SHELL = existsSync("/usr/bin/bash") ? "/usr/bin/bash" : "/bin/bash";

// Every program of the system but its shell, so only the old one is found.
function place(t) {
  const root = mkdtempSync(join(homedir(), ".agent-bash-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  mkdirSync(bin);
  const seen = new Set(["bash"]);
  for (const folder of FOLDERS)
    for (const name of readdirSync(folder))
      if (!seen.has(name)) {
        seen.add(name);
        symlinkSync(join(folder, name), join(bin, name));
      }
  writeFileSync(
    join(bin, "bash"),
    `#!/bin/sh\ncase "$*" in *BASH_VERSINFO*) echo 3; exit;; esac\nexec ${SHELL} "$@"\n`,
  );
  chmodSync(join(bin, "bash"), 0o755);
  return {
    PATH: bin,
    HOME: root,
    AGENT_STATE: join(root, "state"),
    AGENT_CONFIG: join(root, "config"),
  };
}

const PTY = `
import os, pty, sys, time, select, signal
pid, fd = pty.fork()
if pid == 0:
    os.execv(sys.argv[1], sys.argv[1:])
out, said = b"", False
end = time.time() + float(os.environ["PTY_SECONDS"])
late = False
# Read to the end: on a Mac a shell whose terminal has unread output cannot finish,
# so waitpid would never return.
while True:
    if not late and time.time() > end:
        late = True
        os.killpg(pid, signal.SIGKILL)
    if select.select([fd], [], [], 0.2)[0]:
        try: d = os.read(fd, 4096)
        except OSError: break
        if not d: break
        out += d
    if not said and b"[y/N]" in out:
        os.write(fd, os.environ["ANSWER"].encode() + b"\\r"); said = True
sys.stdout.write(out.decode(errors="replace"))
if late: sys.stdout.write("\\nthe terminal run passed its deadline and was killed\\n")
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
`;

async function run(env, answer) {
  const child = spawn("python3", ["-c", PTY, BIN, "bash", "-c", "echo version=$BASH_VERSION"], {
    env: { ...env, ANSWER: answer, PTY_SECONDS: "1200" },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  await once(child, "close");
  return out;
}

test("an old bash is said, and a yes builds a new one that is then used", async (t) => {
  if (!process.env.AGENT_TEST_BUILD_BASH) return t.skip("set AGENT_TEST_BUILD_BASH=1");
  const env = place(t);
  const no = await run(env, "n");
  assert.match(no, /brew install bash/);
  assert.doesNotMatch(no, /built/);
  const quiet = execFileSync(BIN, ["bash", "-c", "echo hi"], { env, encoding: "utf8" });
  assert.equal(quiet, "hi\n");
  const yes = await run(env, "y");
  assert.match(yes, /checksum matches/);
  assert.match(yes, /version=5\.3/, yes);
  const after = execFileSync(BIN, ["bash", "-c", "echo $BASH_VERSINFO"], { env, encoding: "utf8" });
  assert.equal(after, "5\n");
});

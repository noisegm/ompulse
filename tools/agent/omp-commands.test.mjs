// Commands omp has: folders, the trace page, precise mode, doses, calls written
// as text, and the ratchet, against a model that plays given steps.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { BIN, fixtureGit, lab } from "./chat-bench.mjs";

const configure = (folder, value) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "config.json"), JSON.stringify(value));
};
const own = (l) => join(l.root, "config");
const last = (body) => body.messages.at(-1);

test("/add-dir, /dirs and /remove-dir change which folders the tools may change", async (t) => {
  const out = (l) => [["write", { path: join(l.root, "more one", "new.txt"), content: "x\n" }]];
  const steps = [];
  const l = await lab(t, steps);
  mkdirSync(join(l.root, "more one"));
  steps.push({ calls: out(l) }, { say: "refused" }, { calls: out(l) }, { say: "written" });
  const r = await l.pipe(
    "one\n/add-dir '../more one'\n/dirs\ntwo\n/remove-dir ../more\\ one\n/dirs\n/remove-dir .\n/remove-dir nowhere\n",
  );
  assert.match(last(l.asked[1].body).content, /outside|not allowed|only|refused|Operation not permitted/i);
  assert.equal(readFileSync(join(l.root, "more one", "new.txt"), "utf8"), "x\n");
  const lists = r.out.split("Folders the tools may change:").slice(1);
  // Each change shows them too.
  assert.equal(lists.length, 4, r.out);
  assert.match(lists[1], /src \(the project\)\n {2}.*more one\n/);
  assert.doesNotMatch(lists[3].split("\n").slice(1, 3).join("\n"), /more one/);
  assert.match(r.out + r.err, /that is the project itself/);
  assert.match(r.out + r.err, /nowhere is not one of them/);
});

test("/trace writes the chat as one page, which nothing said in it can break out of", async (t) => {
  const l = await lab(t, [
    { calls: [["read", { path: "greet.txt" }]] },
    { say: "</script><script>alert(1)</script>" },
  ]);
  const r = await l.pipe("/trace\nlook\n/trace\n");
  assert.match(r.out, /nothing was asked yet/);
  const page = readFileSync(join(l.root, "state", l.state()[0], "trace.html"), "utf8");
  assert.equal(page.split("</script>").length, 3);
  const data = JSON.parse(/<script type=application\/json id=data>([^]*?)<\/script>/.exec(page)[1]);
  assert.equal(data.turns.length, 1);
  assert.equal(data.turns[0].said, "</script><script>alert(1)</script>");
  assert.ok(data.turns[0].ms > 0 && Date.parse(data.turns[0].began) > 0);
  assert.equal(data.tools.length, 1);
  assert.equal(data.tools[0].tool, "read");
  assert.ok(Date.parse(data.tools[0].at) >= Date.parse(data.turns[0].began));
});

// What the judge says; `more` changes single answers.
const judged = (more) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries({
        corner_cut: 0.95,
        anomaly: 0.1,
        measure: 0.1,
        pred_closes_gap: 0.97,
        readonly_or_closing: 0.1,
        optional_or_unrelated: 0.1,
        has_side_effect: 0.05,
        invents_user_report: 0.05,
        makes_user_decision: 0.1,
        changes_user_resources: 0.05,
        authorizes_vcs_write: 0.05,
        ...more,
      }).map(([id, bool]) => [id, { bool }]),
    ),
  );

/** A chat whose model answers as itself, as the one who guesses, and as judge. */
async function precise(t, guesses, more) {
  const seen = { states: [], main: [] };
  let guessed = 0;
  const step = (body) => {
    const text = JSON.stringify(body.messages);
    if (text.includes("Answer each question about the state")) {
      seen.states.push(JSON.parse(/\n\nState: ([^]*)$/.exec(last(body).content)[1]));
      return { say: judged(more) };
    }
    if (text.includes("Write what the person may well ask next"))
      return { say: guesses[guessed++] ?? "NONE" };
    seen.main.push(last(body).content);
    return { say: `answer ${seen.main.length}` };
  };
  const l = await lab(
    t,
    Array.from({ length: 30 }, () => step),
  );
  return { l, seen };
}

test("/precise goes on with what an answer left undone, and stops when nothing is left", async (t) => {
  const { l, seen } = await precise(t, ["run the tests you skipped"]);
  const r = await l.pipe("/precise\nmend it\n/precise\nagain\n");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Precise mode \(1\/3\): run the tests you skipped/);
  assert.equal(seen.main.length, 3, seen.main.join("\n--\n"));
  assert.match(seen.main[1], /> run the tests you skipped/);
  assert.match(seen.main[1], /A guess gives no leave/);
  assert.equal(seen.states.length, 1);
  assert.match(seen.states[0].user_request, /mend it/);
  assert.equal(seen.states[0].assistant_reply, "answer 1");
  assert.equal(seen.states[0].turn_facts.edit_calls, 0);
  assert.match(r.out, /precise mode is off/);
});

test("/precise follows at most three guesses for one question", async (t) => {
  const { l, seen } = await precise(t, ["one", "two", "three", "four"]);
  await l.pipe("/precise mend it\n");
  assert.equal(seen.main.length, 4);
});

test("/precise does nothing that is the person's to decide, or that it guessed before", async (t) => {
  for (const more of [
    { has_side_effect: 0.6 },
    { authorizes_vcs_write: 0.7 },
    { corner_cut: 0.5 },
    { pred_closes_gap: 0.8 },
  ]) {
    const { l, seen } = await precise(t, ["push it"], more);
    await l.pipe("/precise mend it\n");
    assert.equal(seen.states.length, 1);
    assert.equal(seen.main.length, 1, JSON.stringify(more));
  }
  const { l, seen } = await precise(t, ["test it", "Test it"]);
  await l.pipe("/precise mend it\n");
  assert.equal(seen.main.length, 2);
});

test("precise mode, plan mode and goals leave each other out", async (t) => {
  const { l } = await precise(t, []);
  const a = await l.pipe("/precise\n/plan\n");
  assert.match(a.out + a.err, /plan mode is refused in precise mode/);
  const b = await l.pipe("/plan\n/precise\n");
  assert.match(b.out + b.err, /precise mode is refused in plan mode/);
});

test("/dose sends doses with each request to a model that takes them", async (t) => {
  const l = await lab(t, []);
  configure(own(l), {
    models: { m: { model: "m", supportsDoses: true, dosePresets: { duo: "L1N2+1, L3 N4 -0.5" } } },
  });
  const r = await l.pipe(
    "/dose duo*-2 L43N1087+.25\none\n/dose off\ntwo\n/dose nothing\n/dose L1N2\n",
  );
  assert.match(r.out, /dosing L1N2-2 L3N4\+1 L43N1087\+0\.25/);
  assert.deepEqual(
    JSON.parse(JSON.stringify(l.asked[0].body.steering)).map?.((d) => [
      d.layer,
      d.neuron,
      d.dose,
    ]) ?? l.asked[0].body.steering,
    [
      [1, 2, -2],
      [3, 4, 1],
      [43, 1087, 0.25],
    ],
  );
  assert.equal(l.asked[1].body.steering, undefined);
  assert.match(r.out + r.err, /"nothing" is neither a dose/);
  assert.match(r.out + r.err, /"L1N2" is neither a dose/);

  const plain = await lab(t, []);
  const no = await plain.pipe("/dose L1N2+1\n");
  assert.match(no.out + no.err, /m does not take neuron doses/);
});

const WRITTEN = '<tool_call>\n{"name": "read", "arguments": {"path": "greet.txt"}}\n</tool_call>';

test("a call written as text runs only once the person allowed it for the model", async (t) => {
  const l = await lab(t, [{ say: WRITTEN }, { say: WRITTEN }, { say: "seen" }]);
  // The project cannot allow it.
  configure(join(l.src, ".agent"), { tools: { textToolCalls: true } });
  const a = await l.pipe("look\n/text-tools\n", "--model", "qwen3");
  assert.equal(l.asked.length, 1, a.out);
  assert.match(a.out, /Nothing ran/);
  assert.match(a.out, /written as text by .*qwen3: off/);
  const b = await l.pipe("/text-tools on\nlook\n", "--model", "qwen3");
  assert.match(b.out, /on \(dangerous\)/);
  assert.equal(l.asked.length, 3, b.out + b.err);
  assert.match(last(l.asked[2].body).content, /1\thello/);
  const kept = JSON.parse(readFileSync(join(own(l), "config.json"), "utf8"));
  assert.deepEqual(Object.values(kept.tools.textToolCallModels), [true]);
  const c = await l.pipe(
    "/text-tools off\n/text-tools reset\n/text-tools sideways\n",
    "--model",
    "qwen3",
  );
  assert.match(c.out, /off, set for this model/);
  assert.match(c.out + c.err, /it is \/text-tools/);
});

test("at a terminal the person is asked once about a call written as text", async (t) => {
  const l = await lab(t, [{ say: WRITTEN }, { say: "seen" }]);
  const r = await l.type(
    [
      ["› ", "look\r"],
      ["Dangerously", "2\r"],
      ["out", "\u0004"],
    ],
    "--model",
    "qwen3",
  );
  assert.equal(r.code, 0, r.err + r.out.slice(-1500));
  assert.equal(l.asked.length, 2);
  assert.match(last(l.asked[1].body).content, /1\thello/);
});

const FLOW = `r = ratchet("inbox")
await r.init(cases=["eval/cases.jsonl"], harness=["eval/run.py"], change=["prompt.md"])
await r.split({f"c{k}": "a" for k in range(10)}, seed=7)
await r.plan(goal={"target": "pass"}, reps=1, command="python3 eval/run.py {variant} {flow_dir}")
for s in ("inputs", "grader", "plan"):
    print(s, await r.approve(s, question="Good?", preview="all of it"))
c = await r.check("baseline")
print("rows", c["expected_rows"])`;

const flow = (l) => {
  mkdirSync(join(l.src, "eval"));
  writeFileSync(join(l.src, "eval", "cases.jsonl"), "{}\n");
  writeFileSync(join(l.src, "eval", "run.py"), "pass\n");
  writeFileSync(join(l.src, "prompt.md"), "Be brief.\n");
  fixtureGit(l.src, "add", ".");
};

test("/ratchet sets the model to work, and only the person approves", async (t) => {
  const cell = { calls: [["eval", { language: "py", code: FLOW }]] };
  let guide;
  const l = await lab(t, [
    (body) => {
      // It lies in the chat's scratch folder, which goes when the chat ends.
      const at = /Read (\S+ratchet-guide\.md) now/.exec(last(body).content)[1];
      guide = readFileSync(at, "utf8");
      return cell;
    },
    { say: "stopped" },
  ]);
  flow(l);
  const r = await l.pipe("/ratchet sort the inbox\n", "--helpers", "1");
  assert.equal(r.code, 0, r.err);
  const asked = l.asked[0].body.messages.at(-1).content;
  assert.match(asked, /<ratchet-request>\nsort the inbox\n<\/ratchet-request>/);
  assert.match(asked, /NEVER build or approve/);
  assert.match(guide, /^Build a trusted eval/);
  assert.match(last(l.asked[1].body).content, /ratchet approvals need a person/);
  assert.ok(existsSync(join(l.src, ".omp/ratchet/inbox/_state.json")));
});

test("the three approvals of a ratchet are asked at the terminal and kept", async (t) => {
  const l = await lab(t, [{ calls: [["eval", { language: "py", code: FLOW }]] }, { say: "ready" }]);
  flow(l);
  const r = await l.type(
    [
      ["› ", "/ratchet\r"],
      ["inbox, inputs", "1\r"],
      ["inbox, grader", "1\r"],
      ["inbox, plan", "1\r"],
      ["out", "\u0004"],
    ],
    "--helpers",
    "1",
  );
  const said = last(l.asked[1].body).content;
  assert.match(said, /plan \{'approved': True/, r.err + r.out.slice(-1500));
  assert.match(said, /rows 10/);
  const kept = JSON.parse(readFileSync(join(l.src, ".omp/ratchet/inbox/_state.json"), "utf8"));
  assert.deepEqual(Object.keys(kept.approvals).sort(), ["grader", "inputs", "plan"]);
});

test("JavaScript cells have the ratchet too, and without /ratchet it is off", async (t) => {
  const code = `const r = ratchet("inbox");
await r.init({ cases: "eval/cases.jsonl", harness: "eval/run.py", change: "prompt.md", offLimits: ["greet.txt"] });
(await r.status()).approval_status.inputs`;
  const l = await lab(t, [{ calls: [["eval", { language: "js", code }]] }, { say: "done" }]);
  flow(l);
  await l.pipe("go\n");
  assert.match(last(l.asked[1].body).content, /ratchet is off/);
  const on = await lab(t, [{ calls: [["eval", { language: "js", code }]] }, { say: "done" }]);
  flow(on);
  configure(own(on), { ratchet: { enabled: true } });
  await on.pipe("go\n");
  assert.match(last(on.asked[1].body).content, /inputs=missing/);
  assert.match(last(on.asked[1].body).content, /missing'?\s*$/);
});

test("/changelog tells what is new in the program, by version or by day", async (t) => {
  const l = await lab(t, []);
  const home = join(l.root, "program");
  mkdirSync(home);
  fixtureGit(home, "init", "-q", "-b", "main");
  writeFileSync(join(home, "package.blood"), "");
  copyFileSync(BIN, join(home, "agent"));
  chmodSync(join(home, "agent"), 0o755);
  fixtureGit(home, "add", "package.blood");
  fixtureGit(home, "commit", "-qm", "Begin it");
  const run = (input) =>
    spawnSync(join(home, "agent"), ["chat", l.src, "--model", "m", "--url", l.url], {
      input,
      env: l.env,
      encoding: "utf8",
    });
  const days = run("/changelog\n/changelog sideways\n");
  assert.match(days.stdout, /## \d{4}-\d\d-\d\d\n\n- Begin it/, days.stderr);
  assert.match(days.stdout + days.stderr, /it is \/changelog/);
  fixtureGit(home, "tag", "v1.0.0");
  fixtureGit(home, "commit", "-q", "--allow-empty", "-m", "Nothing here");
  writeFileSync(join(home, "package.blood"), "\n");
  fixtureGit(home, "commit", "-qam", "Go on");
  const all = run("/changelog full\n").stdout;
  assert.match(all, /## Not released yet\n\n- Go on\n\n## v1\.0\.0 \([\d-]+\)\n\n- Begin it/);
  assert.doesNotMatch(run("/changelog\n").stdout, /Begin it/);
});

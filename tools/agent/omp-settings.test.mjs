// Settings of omp that name servers, spend saved resets of a plan, or cut long
// results: each against programs and servers that only play their part.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { lab } from "./chat-bench.mjs";

const configure = (l, value) => {
  mkdirSync(join(l.root, "config"), { recursive: true });
  writeFileSync(join(l.root, "config", "config.json"), JSON.stringify(value));
};
const config = (l) => JSON.parse(readFileSync(join(l.root, "config", "config.json"), "utf8"));

/** A server that keeps what it was asked and answers with `reply`. */
async function far(t, reply) {
  const asked = [];
  const server = createServer(async (req, res) => {
    const body = JSON.parse((await req.setEncoding("utf8").toArray()).join("") || "{}");
    asked.push({ path: req.url, auth: req.headers.authorization, body });
    const said = reply({ path: req.url, body });
    res.writeHead(said.status ?? 200, { "content-type": "application/json" });
    res.end(JSON.stringify(said));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1` };
}

/** Puts a program in front of the others. */
function program(l, name, body) {
  const bin = join(l.root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, name), body);
  chmodSync(join(bin, name), 0o755);
  l.env.PATH = `${bin}:${process.env.PATH}`;
}

test("auth.unpausedProviders lets a provider be used that has shut down", async (t) => {
  const l = await lab(t, []);
  l.env.INCEPTION_API_KEY = "k-2";
  configure(l, {});
  const no = await l.pipe("hi\n", "--model", "inception/mercury");
  assert.match(no.out + no.err, /Inception shut down the Mercury API after 2026-12-28/);
  // The same name at another address is no matter of omp's.
  configure(l, { providers: { inception: { url: l.url, key_env: "INCEPTION_API_KEY" } } });
  assert.match((await l.pipe("hi\n", "--model", "inception/mercury")).out, /ok/);
  // With the setting the key goes out; here it goes nowhere, by a proxy that is not there.
  configure(l, { auth: { unpausedProviders: ["inception"] }, retry: { enabled: false } });
  l.env.HTTPS_PROXY = "http://127.0.0.1:9";
  const yes = await l.pipe("hi\n", "--model", "inception/mercury");
  assert.doesNotMatch(yes.out + yes.err, /shut down/);
  assert.match(yes.out + yes.err, /curl/);
  assert.equal(l.asked.length, 1);
});

test("shellMinimizer.legacyFilters leaves pytest's output whole", async (t) => {
  const report = `${Array.from({ length: 60 }, (_, k) => `tests/test_a.py::test_${k} PASSED [ ${k}%]`).join("\n")}\n60 passed`;
  for (const legacyFilters of [false, true]) {
    const l = await lab(t, [{ calls: [["bash", { command: "pytest -v" }]] }, { say: "done" }]);
    configure(l, { shellMinimizer: { legacyFilters } });
    writeFileSync(join(l.src, "report"), report);
    const path = join(l.src, "bin");
    mkdirSync(path);
    writeFileSync(join(path, "pytest"), `#!/bin/sh\ncat '${join(l.src, "report")}'\n`);
    chmodSync(join(path, "pytest"), 0o755);
    l.env.PATH = `${path}:${process.env.PATH}`;
    await l.pipe("test it\n");
    const got = l.asked[1].body.messages.at(-1).content;
    assert.equal(got.includes("test_7 PASSED"), legacyFilters, got);
    assert.match(got, /60 passed/);
  }
});

test("mnemopi's own servers do the memory's meanings and its words", async (t) => {
  const reply = ({ path, body }) =>
    path.endsWith("/embeddings")
      ? { data: body.input.map((_, index) => ({ index, embedding: [1, 0, 0] })) }
      : { choices: [{ message: { role: "assistant", content: "- Oak was chosen." } }] };
  const meanings = await far(t, reply);
  const words = await far(t, reply);
  const l = await lab(t, []);
  l.env.MEANINGS_KEY = "k-from-the-environment";
  const set = (llm_mode) =>
    configure(l, {
      memory: { kind: "bank", worker: "small" },
      bank: { every: 1, llm_mode },
      mnemopi: {
        embeddingApiUrl: `${meanings.url}/`,
        embeddingApiKey: "MEANINGS_KEY",
        embeddingModel: "team/meaning",
        llmBaseUrl: words.url,
        llmApiKey: "k-itself",
      },
    });
  set("remote");
  await l.pipe("use oak\n");
  for (let k = 0; k < 200 && !(words.asked.length && meanings.asked.length); k += 1)
    await new Promise((r) => setTimeout(r, 50));
  const trouble = join(l.root, "state", "shared", "memory", "trouble.jsonl");
  assert.ok(meanings.asked.length && words.asked.length, `${JSON.stringify(words.asked)} ${existsSync(trouble) && readFileSync(trouble, "utf8")}`);
  assert.equal(meanings.asked[0].path, "/v1/embeddings");
  assert.equal(meanings.asked[0].body.model, "team/meaning");
  assert.equal(meanings.asked[0].auth, "Bearer k-from-the-environment");
  assert.equal(words.asked[0].path, "/v1/chat/completions");
  assert.equal(words.asked[0].body.model, "small");
  assert.equal(words.asked[0].auth, "Bearer k-itself");
  // omp takes the address of the words only where the mode is remote.
  const before = words.asked.length;
  set("online");
  await l.pipe("use elm\n");
  for (let k = 0; k < 200 && !l.asked.some((a) => a.body.model === "small"); k += 1)
    await new Promise((r) => setTimeout(r, 50));
  assert.ok(l.asked.some((a) => a.body.model === "small"));
  assert.equal(words.asked.length, before);
});

// Codex with a plan: the turn fails while the weekly limit is used up.
const CODEX = `#!/usr/bin/env python3
import json,os,sys,time
at=os.environ["PLAN"]
def plan(): return json.load(open(at))
def told(x): open(at+".told","a").write(json.dumps(x)+"\\n")
if sys.argv[1]=="mcp": print("[]");sys.exit(0)
def out(x): print(json.dumps(x),flush=True)
for l in sys.stdin:
    m=json.loads(l);i=m.get("id");k=m.get("method","")
    if k=="initialize": out({"id":i,"result":{}})
    elif k in("thread/start","thread/resume"): out({"id":i,"result":{"thread":{"id":"t"}}})
    elif k=="turn/start":
        out({"id":i,"result":{"turn":{"id":"u"}}});told("turn")
        end={"id":"u","status":"completed"}
        if plan()["used"]>=100: end={"id":"u","status":"failed","error":{"message":"You've hit your usage limit."}}
        else: out({"method":"item/agentMessage/delta","params":{"threadId":"t","itemId":"a","delta":"It goes on."}})
        out({"method":"turn/completed","params":{"threadId":"t","turn":end}})
    elif k=="account/rateLimits/read":
        p=plan();now=int(time.time())
        out({"id":i,"result":{"accountId":"acc","rateLimits":{"planType":"pro","primary":{"usedPercent":5,"resetsAt":now+9000,"windowDurationMins":300},"secondary":{"usedPercent":p["used"],"resetsAt":p.get("next",now+200000),"windowDurationMins":10080}},"rateLimitResetCredits":{"availableCount":p["saved"],"credits":[{"id":"c%d"%n,"status":"available","expiresAt":p.get("ends",now+900000)+n} for n in range(p["saved"])]}}})
    elif k=="account/rateLimitResetCredit/consume":
        p=plan();told(m["params"]);r=p.get("outcome","reset")
        if r=="reset": p["used"]=0;p["saved"]-=1;json.dump(p,open(at,"w"))
        out({"id":i,"result":{"outcome":r}})
`;

/** A chat with that Codex; `plan` is what its account has. */
async function planned(t, plan, settings) {
  const l = await lab(t, []);
  program(l, "codex", CODEX);
  l.env.PLAN = join(l.root, "plan.json");
  l.plan = (p) => writeFileSync(l.env.PLAN, JSON.stringify(p));
  l.plan(plan);
  configure(l, settings);
  l.told = () =>
    existsSync(`${l.env.PLAN}.told`)
      ? readFileSync(`${l.env.PLAN}.told`, "utf8")
          .trim()
          .split("\n")
          .map((x) => JSON.parse(x))
      : [];
  l.spent = () => l.told().filter((x) => x !== "turn");
  return l;
}
const codex = ["--engine", "codex"];

test("a saved Codex reset is spent when that is agreed for good, and the turn goes on", async (t) => {
  const l = await planned(
    t,
    { used: 100, saved: 2 },
    { codexResets: { autoRedeemWeekly: "yes", autoRedeem5h: "no" } },
  );
  const r = await l.pipe("go\n", ...codex);
  assert.match(r.out, /spent a saved Codex reset, 1 left[^]*It goes on\./);
  assert.equal(l.spent().length, 1);
  assert.match(l.spent()[0].idempotencyKey, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-8[\da-f]{3}-[\da-f]{12}$/);
  assert.equal(l.spent()[0].creditId, "c0");
  assert.equal(l.told().filter((x) => x === "turn").length, 2);
});

test("no saved Codex reset is spent without leave, below the reserve, or twice", async (t) => {
  const yes = { autoRedeemWeekly: "yes", autoRedeem5h: "yes" };
  for (const [codexResets, plan] of [
    [{ autoRedeemWeekly: "no", autoRedeem5h: "yes" }, { used: 100, saved: 2 }],
    [{ ...yes, keepCredits: 2 }, { used: 100, saved: 2 }],
    [{ ...yes, minBlockedMinutes: 6000 }, { used: 100, saved: 2 }],
    [yes, { used: 100, saved: 0 }],
    // Nobody is there to ask through a pipe.
    [{}, { used: 100, saved: 2 }],
  ]) {
    const l = await planned(t, plan, { codexResets });
    const r = await l.pipe("go\n", ...codex);
    assert.match(r.out, /hit your usage limit/);
    assert.deepEqual(l.spent(), [], JSON.stringify(codexResets));
  }
  const l = await planned(
    t,
    { used: 100, saved: 2, next: Math.floor(Date.now() / 1000) + 200000, outcome: "nothingToReset" },
    { codexResets: yes },
  );
  const r = await l.pipe("go\nagain\n", ...codex);
  assert.match(r.out, /nothing to reset/);
  assert.equal(l.spent().length, 1);
  // Another chat knows of it too.
  await l.pipe("go\n", ...codex);
  assert.equal(l.spent().length, 1);
});

test("the person is asked before a saved reset is spent, and the answer can be kept", async (t) => {
  const l = await planned(t, { used: 100, saved: 2 }, {});
  const r = await l.type(
    [
      ["›", "go\r", 1],
      ["Spend one of 2 saved resets", "2\r", 1],
      ["It goes on.", "/quit\r", 1],
    ],
    ...codex,
  );
  assert.match(r.out, /It goes on\./, r.err);
  assert.equal(l.spent().length, 1);
  assert.equal(config(l).codexResets.autoRedeemWeekly, "yes");
  assert.equal(config(l).codexResets.autoRedeem5h, undefined);
});

test("a Codex reset about to expire is spent at a turn's end, and a new one is celebrated", async (t) => {
  const soon = Math.floor(Date.now() / 1000) + 3600;
  const l = await planned(
    t,
    { used: 50, saved: 1, ends: soon },
    { codexResets: { autoRedeemWeekly: "yes", autoRedeem5h: "yes" } },
  );
  const turn = (after) => [
    ["›", "go\r", 1],
    [after, "/quit\r", 1],
  ];
  await l.type(turn("spent a saved Codex reset"), ...codex);
  assert.equal(l.spent().length, 1);

  for (const expirySalvage of [false, true]) {
    const still = await planned(
      t,
      { used: 50, saved: 1, ends: soon },
      { codexResets: { autoRedeemWeekly: "yes", autoRedeem5h: "yes", expirySalvage, salvageHorizonHours: expirySalvage ? 0.5 : 12 } },
    );
    await still.type([["›", "go\r", 1], ["It goes on.", "/quit\r", 2]], ...codex);
    assert.deepEqual(still.spent(), []);
  }

  const party = await planned(
    t,
    { used: 50, saved: 0 },
    { tui: { codexResetFireworks: true }, codexResets: { autoRedeemWeekly: "no", autoRedeem5h: "no" } },
  );
  await party.type([["›", "go\r", 1], ["It goes on.", "/quit\r", 2]], ...codex);
  party.plan({ used: 50, saved: 2 });
  // The next look is some minutes later.
  const kept = join(party.root, "state", "shared");
  const at = JSON.parse(readFileSync(join(kept, "resets.json"), "utf8"));
  writeFileSync(join(kept, "resets.json"), JSON.stringify({ ...at, swept: 1 }));
  const r = await party.type(turn("resets banked"), ...codex);
  assert.match(r.out, /2 resets banked · 2 available/);
});

// omp with one Claude account whose weekly limit is used up; Claude Code fails
// until a reset was spent.
const OMP = `#!/usr/bin/env python3
import json,os,sys,time
at=os.environ["PLAN"];p=json.load(open(at));a=sys.argv[1:];now=int(time.time())
open(at+".told","a").write(json.dumps(a)+"\\n")
who={"email":"me@x","orgId":"org"}
if a[:3]==["usage","reset","--json"]:
    when=time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime(now+900000))
    print(json.dumps({"accounts":[{"provider":"anthropic","credentialId":7,**who,"availableCount":p["saved"],"redeemableCount":p["saved"],"nextCreditId":"g1","credits":[{"id":"g1","program":"cedar_ember","status":"available","remainingCount":1,"usable":True,"clears":p["clears"],"expiresAt":when}]}]}))
elif a[:2]==["usage","reset"]: p["used"]=0;p["saved"]-=1;json.dump(p,open(at,"w"));print("done")
elif a[:2]==["usage","--json"]:
    print(json.dumps({"reports":[{"provider":"anthropic","fetchedAt":now*1000,"metadata":who,"limits":[{"id":p["limit"],"window":{"resetsAt":(now+200000)*1000},"amount":{"usedFraction":p["used"]}}]}]}))
`;
const CLAUDE = `#!/usr/bin/env python3
import json,os,sys
p=json.load(open(os.environ["PLAN"]))
if "auth" in sys.argv: print(json.dumps({"loggedIn":True,"email":p["email"],"orgId":"org"}));sys.exit(0)
bad=p["used"]>=1
text="You've hit your weekly limit" if bad else "It goes on."
if not bad: print(json.dumps({"type":"assistant","message":{"content":[{"type":"text","text":text}]}}),flush=True)
print(json.dumps({"type":"result","subtype":"success","is_error":bad,"result":text,"session_id":"s","total_cost_usd":0}),flush=True)
`;

test("a saved Claude reset goes through omp, for the account Claude Code is signed in to", async (t) => {
  const run = async (plan, claudeResets) => {
    const l = await lab(t, []);
    l.env.PLAN = join(l.root, "plan.json");
    writeFileSync(l.env.PLAN, JSON.stringify({ used: 1, saved: 1, email: "me@x", limit: "anthropic:7d", clears: ["anthropic:5h", "anthropic:7d"], ...plan }));
    program(l, "omp", OMP);
    program(l, "claude", CLAUDE);
    l.env.OMP_BIN = join(l.root, "bin", "omp");
    l.env.CLAUDE_BIN = join(l.root, "bin", "claude");
    configure(l, { claudeResets });
    const r = await l.pipe("go\n", "--engine", "claude", "--model", "fable");
    const told = existsSync(`${l.env.PLAN}.told`)
      ? readFileSync(`${l.env.PLAN}.told`, "utf8").trim().split("\n").map((x) => JSON.parse(x))
      : [];
    return { out: r.out + r.err, spent: told.filter((a) => a[1] === "reset" && a[2] !== "--json") };
  };
  const yes = await run({}, { autoRedeemWeekly: "yes" });
  assert.match(yes.out, /spent a saved Claude reset of me@x, 0 left[^]*It goes on\./);
  assert.deepEqual(yes.spent, [["usage", "reset", "anthropic/7:g1"]]);
  const fable = { limit: "anthropic:7d:fable", clears: ["anthropic:7d:fable"] };
  assert.equal((await run(fable, { autoRedeemFable: "yes" })).spent.length, 1);
  for (const [plan, set] of [
    [{}, { autoRedeemWeekly: "no" }],
    [{}, { autoRedeemWeekly: "yes", keepCredits: 1 }],
    [{}, { autoRedeemWeekly: "yes", minBlockedMinutes: 6000 }],
    [{ clears: ["anthropic:5h"] }, { autoRedeemWeekly: "yes", autoRedeem5h: "yes" }],
    [fable, { autoRedeemWeekly: "yes", autoRedeemFable: "no" }],
  ])
    assert.deepEqual((await run(plan, set)).spent, [], JSON.stringify(set));
  const other = await run({ email: "you@x" }, { autoRedeemWeekly: "yes" });
  assert.match(other.out, /needs omp signed in to the same Claude account/);
  assert.deepEqual(other.spent, []);
});

/** A chat in the Spotlight experiment; `score` gives the rank of a line. */
async function spotlit(t, steps, score, experiment = {}, more = {}) {
  const spot = await far(t, ({ body }) => ({
    answers: Object.fromEntries(
      Object.keys(body.questions).map((q) => [q, { scores: body.items.map((x) => score(x, q)) }]),
    ),
  }));
  const l = await lab(t, steps);
  l.env.STENCIL_API_KEY = "st-1";
  l.spot = spot;
  configure(l, {
    spotlight: { url: `${spot.url}/spotlight`, experiment: { enabled: true, holdout: 0, scoreFree: 0, ...experiment } },
    ...more,
  });
  const lines = Array.from({ length: 300 }, (_, k) => `line ${k} says nothing that is of any use to anyone`);
  lines[150] = "line 150 has the answer: port 8443";
  writeFileSync(join(l.src, "long.txt"), `${lines.join("\n")}\n`);
  l.journal = () => {
    const at = join(l.root, "state", l.state()[0], "spotlight.jsonl");
    return existsSync(at) ? readFileSync(at, "utf8").trim().split("\n").map((x) => JSON.parse(x)) : [];
  };
  l.got = (n) => l.asked[n].body.messages.filter((m) => m.role === "tool").at(-1).content;
  return l;
}
const look = { calls: [["bash", { command: "cat long.txt" }]] };
const best = (x) => (x.includes("8443") ? 1 : 0.01);

test("the Spotlight experiment cuts a long result to what matters, and keeps all of it", async (t) => {
  const l = await spotlit(
    t,
    [
      look,
      (body) => {
        const [, path] = /\[cut: (.+)\]$/u.exec(body.messages.at(-1).content);
        return { calls: [["bash", { command: `sed -n '20,60p' ${path}` }]] };
      },
      { say: "8443" },
    ],
    best,
  );
  await l.pipe("which port?\n");
  const cut = l.got(1);
  assert.match(cut, /^line 0 [^]*… \[\d+-\d+\]\n[^]*line 150 has the answer[^]*line 299 /u);
  assert.ok(cut.length < 3600, `${cut.length}`);
  // What was hidden can be read, whole.
  assert.match(l.got(2), /line 25 [^]*line 40 /u);
  const [asked] = l.spot.asked;
  assert.equal(asked.auth, "Bearer st-1");
  assert.equal(asked.body.state.task, "which port?");
  assert.equal(asked.body.questions.line.probe, "The most important line in this output is: `");
  const [session, shape] = l.journal();
  assert.equal(session.type, "spotlight:session");
  assert.equal(shape.type, "spotlight:shape");
  assert.equal(shape.arm, "scored");
  assert.equal(shape.ranked, "spotlight");
  assert.ok(shape.cut < shape.bytes);
});

test("holdout, scoreFree, tools and enabled each decide what the experiment does", async (t) => {
  const run = async (experiment, score = best) => {
    const l = await spotlit(t, [look, { say: "ok" }], score, experiment);
    await l.pipe("which port?\n");
    return { text: l.got(1), asked: l.spot.asked.length, arm: l.journal()[1]?.arm };
  };
  const held = await run({ holdout: 1 });
  assert.doesNotMatch(held.text, /\[cut: /);
  assert.equal(held.arm, "holdout");
  assert.equal(held.asked, 1);
  const free = await run({ scoreFree: 1 });
  assert.match(free.text, /\[cut: /);
  assert.equal(free.arm, "scoreFree");
  assert.equal(free.asked, 0);
  for (const experiment of [{ enabled: false }, { tools: ["read"] }]) {
    const none = await run(experiment);
    assert.doesNotMatch(none.text, /\[cut: /);
    assert.equal(none.asked, 0);
  }
  assert.match((await run({ tools: ["bash"] })).text, /8443[^]*\[cut: /);
});

test("without an answer from Spotlight a result is still cut, by its ends", async (t) => {
  const l = await spotlit(t, [look, { say: "ok" }], best);
  delete l.env.STENCIL_API_KEY;
  await l.pipe("which port?\n");
  assert.match(l.got(1), /\[cut: /);
  assert.equal(l.journal()[1].ranked, "ends");
  assert.match(l.journal()[1].cause, /stencil/);
});

test("compaction.spotlightTargetTokens moves the results that matter least into files", async (t) => {
  const steps = ["one", "two", "three", "four"].map((x) => ({
    calls: [["bash", { command: `echo result ${x}; cat long.txt` }]],
  }));
  const run = async (spotlightTargetTokens) => {
    const l = await spotlit(
      t,
      [...steps, { say: "ok" }, { say: "then" }],
      // The second result is what is needed next.
      (x) => (x.includes("result two") ? 1 : 0.1),
      { tools: ["read"] },
      {
        compaction: { threshold_tokens: 50, method_order: ["spotlight"], keep_recent_tokens: 1, spotlightTargetTokens },
      },
    );
    await l.pipe("look\nand now?\n");
    return l;
  };
  const l = await run(10);
  const asked = l.spot.asked.find((a) => a.body.questions.followup);
  assert.ok(asked, "Spotlight was asked");
  assert.ok(asked.body.questions.state.probe.includes("active working state"));
  const text = l.asked.map((a) => JSON.stringify(a.body.messages)).join("\n");
  assert.match(text, /Output truncated to save room/);
  const never = await run(1000000);
  assert.ok(!never.spot.asked.some((a) => a.body.questions.followup));
});

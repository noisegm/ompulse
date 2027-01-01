// `/tan` gives work to a helper of the person's own, `/omfg` makes a rule of a
// complaint, and `--untrusted-project` takes nothing that the project brings.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { lab, typing } from "./chat-bench.mjs";

const put = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
};
const last = (body) => body.messages.at(-1).content;
const helped = (body) => JSON.stringify(body.messages).includes("You are tan-1");
const chat = (l) => ["chat", l.src, "--model", "m", "--url", l.url];

test("/tan works beside the talk, and only the person is told", async (t) => {
  const l = await lab(
    t,
    Array(12).fill((body) => {
      if (!helped(body)) return { say: `main heard: ${last(body).slice(-40)}` };
      if (body.messages.at(-1).role === "tool") return { say: "The note is written." };
      return { calls: [["write", { path: "note.txt", content: "aside\n" }]] };
    }),
  );
  put(l.env.AGENT_CONFIG, { "config.json": '{"task":{"isolation_enabled":false}}' });
  const ui = await typing(t, l, ...chat(l));
  await ui.see(/›/u);
  ui.type("we call it Osprey\r");
  await ui.see(/main heard/u);
  await ui.see(/›[^]*$/u);
  ui.type("/tan write a note\r");
  await ui.see(/tan-1 works on it/u);
  await ui.see(/tan-1 is done: write a note[^]*The note is written\./u);
  assert.equal(readFileSync(join(l.src, "note.txt"), "utf8"), "aside\n");
  // It knew what was said, and the model of the chat hears nothing of it.
  const first = l.asked.find((a) => helped(a.body)).body;
  assert.match(JSON.stringify(first.messages), /Osprey/u);
  ui.type("and now?\r");
  await ui.see(/main heard/u);
  const main = l.asked.at(-1).body;
  assert.doesNotMatch(JSON.stringify(main.messages), /tan-1|The note is written/u);
  ui.type("/quit\r");
});

test("/tan typed while the model answers starts at once", async (t) => {
  const l = await lab(
    t,
    Array(12).fill((body) => {
      if (helped(body)) return { say: "Beside it." };
      if (body.messages.at(-1).role === "tool") return { say: "main is over" };
      return { calls: [["bash", { command: "sleep 3; echo slept" }]] };
    }),
  );
  put(l.env.AGENT_CONFIG, { "config.json": '{"task":{"isolation_enabled":false}}' });
  const ui = await typing(t, l, ...chat(l));
  await ui.see(/›/u);
  ui.type("sleep a little\r");
  await ui.see(/sleep 3/u);
  ui.type("/tan look around\r");
  await ui.see(/tan-1 works on it/u);
  await ui.see(/main is over/u);
  await ui.see(/tan-1 is done[^]*Beside it\./u);
  for (const { body } of l.asked) if (!helped(body)) assert.doesNotMatch(last(body), /look around/u);
  ui.type("/quit\r");
});

test("/omfg makes a rule that stops the model from then on", async (t) => {
  const rule = { name: "no-sorry", when: "[Ss]orry", say: "Do not apologise." };
  let drafts = 0;
  const l = await lab(
    t,
    Array(12).fill((body) => {
      const asked = last(body);
      if (asked.includes("it keeps saying sorry")) {
        drafts += 1;
        // The first try matches nothing that was written.
        return { say: JSON.stringify(drafts === 1 ? { ...rule, when: "apologies" } : rule) };
      }
      return { say: asked.includes("Do not apologise") ? "Here it is." : "Sorry, I was wrong.\nMore." };
    }),
  );
  const ui = await typing(t, l, ...chat(l));
  await ui.see(/›/u);
  ui.type("hello\r");
  await ui.see(/Sorry, I was wrong/u);
  await ui.see(/›[^]*$/u);
  ui.type("/omfg it keeps saying sorry\r");
  await ui.see(/Keep this rule\?/u);
  assert.equal(drafts, 2);
  assert.match(l.asked.at(-1).body.messages.at(-1).content, /matches nothing you wrote/u);
  ui.type("\r");
  await ui.see(/it holds from now on/u);
  const kept = JSON.parse(readFileSync(join(l.env.AGENT_CONFIG, "config.json"), "utf8")).watch;
  assert.equal(kept.length, 1);
  assert.equal(kept[0].name, "no-sorry");
  assert.equal(kept[0].when, "[Ss]orry");
  assert.equal(existsSync(join(l.src, ".agent")), false);
  ui.type("again\r");
  await ui.see(/Here it is\./u);
  ui.type("/quit\r");
});

test("/omfg without anyone there keeps nothing, and refuses what is no rule", async (t) => {
  const l = await lab(t, [{ say: "Sorry." }, { say: '{"name":"x","when":"Sorry","say":"Stop."}' }]);
  const r = await l.pipe("hi\n/omfg stop that\n");
  assert.match(r.out, /not kept, since nobody is here/u);
  assert.equal(existsSync(join(l.env.AGENT_CONFIG, "config.json")), false);
  const bad = await lab(t, Array(3).fill({ say: '{"name":"x","when":"(","say":"Stop."}' }));
  const s = await bad.pipe("/omfg stop that\n");
  assert.match(s.out + s.err, /no rule that can be used came of it/u);
  assert.equal(bad.asked.length, 3);
});

test("--untrusted-project leaves out what the project brings, and keeps the person's own", async (t) => {
  const l = await lab(t, []);
  put(l.src, {
    "AGENTS.md": "MARK-guide",
    "deep/AGENTS.md": "x",
    ".agent/RULES.md": "MARK-reminder",
    ".agent/APPEND_SYSTEM.md": "MARK-append",
    ".agent/skills/theirs/SKILL.md": "---\nname: theirs\ndescription: MARK-skill\n---\nx",
    ".agent/agents/theirs.md": "---\nname: theirs\ndescription: MARK-kind\n---\nx",
    ".agent/commands/theirs.md": "MARK-command",
    ".agent/config.json": '{"watch":[{"when":"zzz","say":"MARK-watch"}]}',
  });
  put(l.env.AGENT_CONFIG, { "AGENTS.md": "OWN-guide", "RULES.md": "OWN-reminder" });
  const sent = async (...more) => {
    const from = l.asked.length;
    const r = await l.pipe("hi\n/theirs\n", "--helpers", "2", ...more);
    return { all: JSON.stringify(l.asked.slice(from).map((a) => a.body)), said: r.out + r.err };
  };
  const trusted = await sent();
  for (const mark of ["guide", "reminder", "append", "skill", "kind", "command"])
    assert.ok(trusted.all.includes(`MARK-${mark}`), mark);
  assert.match(trusted.all, /deep\/AGENTS\.md/u);
  const { all, said } = await sent("--untrusted-project");
  assert.doesNotMatch(all, /MARK-|deep\/AGENTS\.md/u);
  assert.match(all, /OWN-guide/u);
  assert.match(all, /OWN-reminder/u);
  assert.match(said, /there is no \/theirs/u);
  const refused = await l.pipe("/trust\n", "--untrusted-project");
  assert.match(refused.out + refused.err, /started with --untrusted-project/u);
});

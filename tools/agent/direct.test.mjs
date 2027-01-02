// A model server on this computer is asked over a socket, any other by curl.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { test } from "node:test";
import { BIN, lab } from "./chat-bench.mjs";

const event = (delta, finish_reason = null) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
const WHOLE = `${event({ content: "Grüße " })}${event({ content: "🔎 READY" }, "stop")}data: [DONE]\n\n`;
const OK = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n";

/** Answers each request with bytes of our own; keeps what was asked. */
async function wire(t, ...answers) {
  const asked = [];
  const server = createServer((socket) => {
    let have = Buffer.alloc(0);
    let done = false;
    socket.on("error", () => {});
    socket.on("data", async (more) => {
      have = Buffer.concat([have, more]);
      const head = have.indexOf("\r\n\r\n");
      if (done || head < 0) return;
      const text = have.subarray(0, head).toString();
      if (!text.startsWith("POST"))
        return socket.end("HTTP/1.1 404 No\r\nContent-Length: 0\r\n\r\n");
      if (have.length < head + 4 + Number(/content-length: (\d+)/i.exec(text)[1])) return;
      done = true;
      asked.push({ head: text, body: JSON.parse(have.subarray(head + 4).toString()) });
      for (const part of answers[Math.min(asked.length, answers.length) - 1]) {
        socket.write(part);
        await new Promise((r) => setTimeout(r, 3));
      }
      socket.end();
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1` };
}

const bytewise = (b) => [...b].map((x) => Buffer.from([x]));
function chunks(text, size) {
  const b = Buffer.from(text);
  const out = [];
  for (let k = 0; k < b.length; k += size) {
    const part = b.subarray(k, k + size);
    out.push(Buffer.from(`${part.length.toString(16)};x=1\r\n`), part, Buffer.from("\r\n"));
  }
  return Buffer.concat([...out, Buffer.from("0\r\n\r\n")]);
}

async function say(t, w, curlrc = "") {
  const l = await lab(t, []);
  const own = join(l.root, "curl");
  mkdirSync(own);
  if (curlrc) writeFileSync(join(own, ".curlrc"), curlrc);
  Object.assign(l.env, { http_proxy: "", all_proxy: "", ALL_PROXY: "", CURL_HOME: own });
  const words = ["chat", l.src, "--model", "m", "--url", w.url, "--say", "hello"];
  return new Promise((done) => {
    const child = execFile(BIN, words, { env: l.env }, (_, out, err) => done({ out, err }));
    child.stdin.end();
  });
}

for (const [name, parts] of [
  ["a length", [`${OK}Content-Length: ${Buffer.byteLength(WHOLE)}\r\n\r\n${WHOLE}`]],
  ["the end of the connection", [`HTTP/1.0 200 OK\r\n\r\n${WHOLE}`]],
  ["chunks that split characters", [`${OK}Transfer-Encoding: chunked\r\n\r\n`, chunks(WHOLE, 7)]],
  [
    "chunks that come byte by byte",
    bytewise(
      Buffer.concat([Buffer.from(`${OK}Transfer-Encoding: chunked\r\n\r\n`), chunks(WHOLE, 40)]),
    ),
  ],
  ["a word to go on first", [`HTTP/1.1 100 Continue\r\n\r\n${OK}\r\n${WHOLE}`]],
])
  test(`an answer framed by ${name} is heard`, async (t) => {
    const w = await wire(t, parts);
    const r = await say(t, w);
    assert.match(r.out, /Grüße 🔎 READY/, r.err);
    assert.equal(w.asked.length, 1);
    assert.match(w.asked[0].head, /^user-agent: ompulse$/im);
    assert.match(w.asked[0].head, /^authorization: Bearer k-1$/im);
  });

test("a connection that breaks before an answer is tried again", async (t) => {
  const w = await wire(t, [""], [`${OK}Content-Length: 900\r\n\r\n`], [`${OK}\r\n${WHOLE}`]);
  const r = await say(t, w);
  assert.match(r.out, /READY/, r.err);
  assert.equal(w.asked.length, 3);
});

test("a refusal is told with its status and is not tried again", async (t) => {
  const w = await wire(t, ["HTTP/1.1 400 Bad\r\nContent-Length: 9\r\n\r\nnot these"]);
  const r = await say(t, w);
  assert.match(r.out + r.err, /not these[^]*error: 400/);
  assert.equal(w.asked.length, 1);
});

test("the wait a busy server asks for is kept", async (t) => {
  const busy = "HTTP/1.1 503 Busy\r\nRetry-After-Ms: 1234\r\nContent-Length: 0\r\n\r\n";
  const w = await wire(t, [busy], [`${OK}\r\n${WHOLE}`]);
  const r = await say(t, w);
  assert.match(r.out + r.err, /in 1234 ms/);
  assert.match(r.out, /READY/);
});

test("curl is used where the person set it up", async (t) => {
  const w = await wire(t, [`${OK}\r\n${WHOLE}`]);
  const r = await say(t, w, 'user-agent = "mine"\n');
  assert.match(r.out, /READY/, r.err);
  assert.match(w.asked[0].head, /^user-agent: mine$/im);
});

// Runs the marking page's own script against the running server, with just enough of a page around it for the script to
// work. test_mark_photos.py starts it: node mark_page.mjs ADDRESS '["yes","back","no"]'. It prints, as JSON, what was on
// screen at each answer (the bytes of the picture the page had loaded, as text) and what the page said at the end.
//
// How it knows that the page is done: every request the page makes goes through get(), which counts as open until the
// whole body is here. Between two requests the page only runs promise callbacks, and those all finish before the next
// timer. So once a timer finds nothing open, the page has nothing left to do, however slow the machine or the server.
const [address, plan] = [process.argv[2], JSON.parse(process.argv[3])];
const pause = () => new Promise((done) => setTimeout(done, 1));
let open = 0, clock = 0, onScreen = null;

class Part {
  constructor() { Object.assign(this, { hidden: false, textContent: "", dataset: {}, heard: {}, src: "" }); }
  addEventListener(kind, act) { (this.heard[kind] ??= []).push(act); }
  click() { for (const act of this.heard.click ?? []) act(); }
  setAttribute() {}
  focus() {}
  scrollIntoView() {}
  append() {}
  replaceChildren() {}
  async decode() {
    const reply = await get(this.src);
    if (!reply.ok) throw new Error("no picture");
    onScreen = await reply.text();
  }
}

async function get(path, options) {
  open += 1;
  try {
    const reply = await fetch(new URL(path, address), options), body = await reply.text();
    return { ok: reply.ok, status: reply.status, text: async () => body, json: async () => JSON.parse(body) };
  } finally { open -= 1; }
}

async function settled() {
  do await pause(); while (open);
}

const parts = new Map(), answers = ["yes", "no"].map((mark) => Object.assign(new Part(), { dataset: { mark } }));
const page = {
  getElementById: (id) => parts.get(id) ?? parts.set(id, new Part()).get(id),
  querySelectorAll: () => answers,
  createElement: () => new Part(),
  addEventListener() {},
};
const html = await (await fetch(address)).text();
const script = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/)[1];
new Function("document", "fetch", "performance", "Image", script)(page, get, { now: () => (clock += 1000) }, Part);
await settled();
const seen = [];
for (const step of plan) {
  if (step === "back") page.getElementById("back").click();
  else {
    seen.push({ picture: onScreen, mark: step });
    answers.find((b) => b.dataset.mark === step).click();
  }
  await settled();
}
console.log(JSON.stringify({ seen, said: page.getElementById("problem").textContent, ended: !page.getElementById("end").hidden && page.getElementById("ask").hidden }));

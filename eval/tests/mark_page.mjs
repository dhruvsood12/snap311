// Runs the marking page's own script against the running server, with just enough of a page around it for the script to
// work. test_mark_photos.py starts it: node mark_page.mjs ADDRESS '["yes","back","no"]'. It prints, as JSON, what was on
// screen at each answer (the bytes of the picture the page had loaded, as text) and what the page said at the end.
const [address, plan] = [process.argv[2], JSON.parse(process.argv[3])];
const pause = () => new Promise((done) => setTimeout(done, 5));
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
  try { return await fetch(new URL(path, address), options); } finally { open -= 1; }
}

async function settled() {
  for (let quiet = 0; quiet < 4; quiet += open ? -quiet : 1) await pause();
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

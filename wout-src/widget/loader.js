// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: dumbbell;

// Wout widget. This script is yours alone: whoever has it can see your widget
// (not your account). Turn it off any time in Wout > Profile > iPhone widget.
const WOUT = __WOUT__;

const files = FileManager.local();
const saved = files.joinPath(files.documentsDirectory(), "wout-widget-code.js");
const start = async code => { await eval(code + "\n;WoutWidget").run(WOUT); };

// Get the newest design; if that fails, use the last one that worked.
let done = false;
try {
  const req = new Request(WOUT.code);
  req.timeoutInterval = 10;
  const code = await req.loadString();
  if (req.response.statusCode === 200 && code.includes("WoutWidget")) {
    await start(code);
    done = true;
    files.writeString(saved, code);
  }
} catch (e) { logError(e); }
if (!done && files.fileExists(saved)) {
  try { await start(files.readString(saved)); done = true; } catch (e) { logError(e); }
}
if (!done) {
  const w = new ListWidget();
  w.addText("Can't reach Wout. It will try again soon.");
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  if (config.runsInApp) await w.presentSmall(); else Script.setWidget(w);
}
Script.complete();

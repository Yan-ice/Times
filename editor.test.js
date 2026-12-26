const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ctx = { console, globalThis: {} };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const file of ["physics.js", "components.js", "solver.js", "boards.js", "editor-core.js"]) {
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx);
}

const { EditorCore, Boards } = ctx;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const scene = EditorCore.emptyScene();
const emptyCheck = EditorCore.validate(scene);
assert(emptyCheck.ok, "empty editor scene should pass the closed-ball self-check");
assert(Array.isArray(emptyCheck.assumptions) && emptyCheck.assumptions.length === 0, "a straight shot lists no extra assumptions");

const trigger = EditorCore.parseScene(fs.readFileSync(path.join(__dirname, "scenes", "trigger.json"), "utf8"));
assert(trigger.instances.length === 4, "editor can read a scene file");
assert(EditorCore.validate(trigger).ok, "loaded trigger scene should pass the closed-ball self-check");
const paradox = EditorCore.parseScene(fs.readFileSync(path.join(__dirname, "scenes", "paradox.json"), "utf8"));
assert(!EditorCore.validate(paradox).ok, "a paradox scene is not valid until every ball closes or hits the target");

const wall = EditorCore.place(scene, "wall", 5, 2);
assert(wall.id === "A" && wall.type === "wall", "placing a wall assigns the wall id");
assert(wall.facing === "E", "a new door starts as a vertical line");
assert(wall.meta.invert === false, "a wall starts active and can be inverted like other devices");
EditorCore.rotate(scene, "A");
assert(EditorCore.instanceById(scene, "A").facing === "S", "rotate turns a door from vertical to horizontal");
EditorCore.rotate(scene, "A");
EditorCore.rotate(scene, "A");
EditorCore.rotate(scene, "A");
const wallSwitch = EditorCore.place(scene, "switch", 4, 3);
EditorCore.updateInstance(scene, wallSwitch.id, { meta: { targets: ["A"] } });
assert(EditorCore.compileCheck(scene).ok, "a switch can target a wall");
EditorCore.remove(scene, wallSwitch.id);
EditorCore.remove(scene, "A");
const placed = EditorCore.place(scene, "mirror", 6, 4);
assert(placed.id === "M" && placed.facing === "slash", "placing a mirror assigns id and default facing");
assert(placed.meta.invert === false, "a new controllable piece starts without invert");
EditorCore.updateInstance(scene, "M", { meta: { invert: true } });
assert(EditorCore.instanceById(scene, "M").meta.invert, "editor can turn invert on");
assert(/"invert": true/.test(EditorCore.serialize(scene)), "saved config keeps invert");
EditorCore.updateInstance(scene, "M", { meta: { invert: false } });
assert(!/"invert"/.test(EditorCore.serialize(scene)), "saved config omits a closed invert flag");
EditorCore.rotate(scene, "M");
assert(EditorCore.instanceById(scene, "M").facing === "backslash", "rotate flips a mirror");
EditorCore.move(scene, "M", 7, 4);
assert(EditorCore.instanceAt(scene, 7, 4).id === "M", "drag moves a component to an empty cell");
EditorCore.rotate(scene, "L");
assert(EditorCore.instanceById(scene, "L").facing === "S", "rotate turns a ball");
const pulse = EditorCore.place(scene, "trigger", 2, 2);
assert(pulse.meta.n === 1, "a new trigger lasts 1 tick until the duration is set");
EditorCore.updateInstance(scene, pulse.id, { meta: { n: 8 } });
assert(EditorCore.instanceById(scene, pulse.id).meta.n === 8, "editor can set trigger duration");
assert(/"n": 8/.test(EditorCore.serialize(scene)), "saved config keeps trigger duration");
const pulseBoard = Boards.compileScene(EditorCore.exportScene(scene));
assert(pulseBoard.controllers.find((c) => c.id === pulse.id).n === 8, "compiled trigger keeps the configured duration");
EditorCore.updateInstance(scene, pulse.id, { meta: { n: 0 } });
assert(EditorCore.instanceById(scene, pulse.id).meta.n === 1, "trigger duration clamps to at least 1 tick");
EditorCore.updateInstance(scene, pulse.id, { meta: { n: 8 } });
EditorCore.rotate(scene, pulse.id);
assert(EditorCore.instanceById(scene, pulse.id).facing === "S", "rotate turns a trigger icon");

const time = EditorCore.place(scene, "time", 8, 4);
EditorCore.updateInstance(scene, time.id, { meta: { dt: 6 } });
EditorCore.rotate(scene, time.id);
assert(EditorCore.instanceById(scene, time.id).facing === "S", "rotate turns a time portal");

const a = EditorCore.place(scene, "space", 3, 2);
const b = EditorCore.place(scene, "space", 3, 6);
assert(a.meta.pair === b.id && b.meta.pair === a.id, "second space portal auto-pairs with the first");

const sw = EditorCore.place(scene, "switch", 4, 5);
EditorCore.updateInstance(scene, sw.id, { meta: { targets: ["M"] } });
assert(EditorCore.compileCheck(scene).ok, "edited scene with wiring should compile");
EditorCore.updateInstance(scene, sw.id, { meta: { targets: ["L"] } });
assert(!EditorCore.compileCheck(scene).ok, "a switch cannot target the ball");
EditorCore.updateInstance(scene, sw.id, { meta: { targets: ["M"] } });
EditorCore.takeOff(scene, "M");
assert(EditorCore.instanceById(scene, "M") && EditorCore.isRemoved(scene, "M"), "taking a control off keeps it in the valid scene record");
assert(/"removed"/.test(EditorCore.serialize(scene)), "saved config records the taken-off controls");
EditorCore.putBack(scene, "M");
assert(!EditorCore.isRemoved(scene, "M"), "put back clears the taken-off record");

const text = EditorCore.serialize(scene);
const roundtrip = EditorCore.parseScene(text);
assert(roundtrip.instances.length === scene.instances.length, "saved config can be read back");
Boards.compileScene(EditorCore.exportScene(roundtrip));

EditorCore.remove(scene, "M");
assert(!EditorCore.instanceById(scene, "M"), "delete removes a component");
assert(!(EditorCore.instanceById(scene, sw.id).meta.targets || []).includes("M"), "delete clears dangling targets");

console.log("editor core ok");

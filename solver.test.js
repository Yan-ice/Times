const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ctx = { console, globalThis: {} };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const file of ["physics.js", "components.js", "solver.js", "boards.js"]) {
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx);
}

const { Solver, Boards, Physics } = ctx;
Boards.loadScenesFromDisk(path.join(__dirname, "scenes"), fs, path);

function summarize(label, board, allowJinn) {
  const result = Solver.solve(board, { allowJinn, maxHistories: 20, maxSeeds: 3 });
  console.log("\n==", label, "jinn=" + allowJinn, "==");
  console.log("histories", result.histories.length, "realizations", result.realizations, "paradox", result.paradox);
  for (const h of result.histories) {
    console.log(
      "  targetT",
      h.targetT,
      "jinns",
      h.jinnCount,
      "collisions",
      h.collisions,
      "lines",
      h.worldlines.map((w) => w.id + "/" + w.born + "/" + w.kind + ":" + w.end + "@" + (w.points.at(-1) || {}).t).join(", ")
    );
  }
  if (!result.histories.length) {
    const probe = Solver.realize(board, []);
    console.log("  empty realize", probe.reason, probe.ok);
  }
  return result;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function chainText(history) {
  return Solver.followChain(history)
    .map((s) => s.id + "[" + s.lifeStart + "," + s.lifeEnd + "]" + (s.successor ? "->" + s.successor : ":" + s.end))
    .join(" ");
}

assert(Boards.SCENES.length === 9, "every preset scene is declared as metadata plus instances");
Boards.SCENES.forEach((scene) => {
  assert(scene.id && scene.name && Array.isArray(scene.instances), scene.id + " is a scene config");
  scene.instances.forEach((inst) => {
    assert(inst.id && inst.type && inst.x != null && inst.y != null, scene.id + " instance has id, type, and position");
  });
});
const compiledTrigger = Boards.triggerGate();
assert(compiledTrigger.timePortals[0].dt === 6, "time portal meta.dt compiles onto the board");
assert(compiledTrigger.controllers[0].n === 6, "trigger meta.n compiles onto the board");
assert((compiledTrigger.cells[4][7].inputs || []).includes("P"), "trigger meta.targets wires the paired portal");
const compiledSpace = Boards.spaceGate();
assert(compiledSpace.spacePortals.find((p) => p.id === "A").pair === "B", "space portal meta.pair compiles");
const compiledSwitch = Boards.switchGate();
assert((compiledSwitch.cells[4][8].inputs || []).includes("S"), "switch meta.targets wires the paired mirror");
assert(!compiledSwitch.devices.some((dev) => dev.type === "ball" || dev.type === "launcher"), "ball is not a controllable device");
assert(!Physics.CONTROLLABLE.ball && !Physics.CONTROLLABLE.launcher, "ball stays outside the controllable set");
let wiredLauncher = false;
try {
  Boards.compileScene({
    id: "bad-wire",
    name: "bad",
    w: 8,
    h: 6,
    instances: [
      { id: "L", type: "ball", x: 1, y: 2, facing: "E" },
      { id: "S", type: "switch", x: 3, y: 2, meta: { targets: ["L"] } },
      { id: "G", type: "target", x: 6, y: 2 },
    ],
  });
} catch (err) {
  wiredLauncher = /不能接到/.test(String(err && err.message ? err.message : err));
}
assert(wiredLauncher, "a switch cannot wire to the ball");
assert(Physics.CONTROLLABLE.wall, "a wall can be wired like a door");
const invertMirrorBoard = Boards.compileScene({
  id: "invert-mirror",
  name: "invert mirror",
  w: 16,
  h: 10,
  tMin: -4,
  tMax: 20,
  instances: [
    { id: "L", type: "ball", x: 1, y: 4, facing: "E" },
    { id: "M", type: "mirror", x: 8, y: 4, facing: "slash", meta: { invert: true } },
    { id: "G", type: "target", x: 13, y: 4 },
  ],
});
assert(invertMirrorBoard.cells[4][8].invert, "meta.invert compiles onto the mirror");
assert(invertMirrorBoard.devices.find((dev) => dev.id === "M").invert, "inverted mirror is marked on the device");
const invertMirror = Solver.solve(invertMirrorBoard, { allowJinn: false });
assert(invertMirror.histories.length === 1, "an inverted unwired mirror stays inactive and lets the ball pass");
assert(invertMirror.histories[0].worldlines[0].points.some((p) => p.x === 13 && p.y === 4), "the ball reaches the target through the inverted mirror");
const invertTargetBoard = Boards.compileScene({
  id: "invert-target",
  name: "invert target",
  w: 8,
  h: 6,
  tMin: -2,
  tMax: 12,
  instances: [
    { id: "L", type: "ball", x: 1, y: 2, facing: "E" },
    { id: "G", type: "target", x: 4, y: 2, meta: { invert: true } },
  ],
});
const invertTarget = Solver.realize(invertTargetBoard, []);
assert(invertTarget.world.finished.some((ball) => ball.end === "rim"), "an inverted unwired target stays inactive");
const invertSwitchBoard = Boards.compileScene({
  id: "invert-switch-mirror",
  name: "invert switch mirror",
  w: 16,
  h: 10,
  tMin: -4,
  tMax: 20,
  instances: [
    { id: "L", type: "ball", x: 1, y: 4, facing: "E" },
    { id: "S", type: "switch", x: 4, y: 4, meta: { targets: ["M"] } },
    { id: "M", type: "mirror", x: 8, y: 4, facing: "slash", meta: { invert: true } },
    { id: "G", type: "target", x: 13, y: 4 },
  ],
});
const invertSwitch = Solver.realize(invertSwitchBoard, []);
assert(invertSwitch.world.finished.some((ball) => ball.x === 8 && ball.y < 4), "a high switch activates an inverted mirror");
const invertCtrlBoard = Boards.compileScene({
  id: "invert-switch",
  name: "invert switch",
  w: 16,
  h: 10,
  tMin: -4,
  tMax: 20,
  instances: [
    { id: "L", type: "ball", x: 1, y: 4, facing: "E" },
    { id: "S", type: "switch", x: 4, y: 4, meta: { invert: true, targets: ["M"] } },
    { id: "M", type: "mirror", x: 8, y: 4, facing: "slash" },
    { id: "G", type: "target", x: 13, y: 4 },
  ],
});
const invertCtrl = Solver.buildCircuit(invertCtrlBoard, [
  { path: [{ t: 3, x: 4, y: 4 }] },
]);
assert(invertCtrl.level("S", 3) === 0 && invertCtrl.level("S", 4) === 0, "an inverted unwired switch stays inactive and ignores the hit");
const wallBoard = Boards.compileScene({
  id: "wall-hit",
  name: "wall",
  w: 8,
  h: 6,
  tMin: -2,
  tMax: 12,
  instances: [
    { id: "L", type: "ball", x: 1, y: 2, facing: "E" },
    { id: "A", type: "wall", x: 4, y: 2 },
    { id: "G", type: "target", x: 6, y: 2 },
  ],
});
const wallHit = Solver.realize(wallBoard, []);
assert(wallHit.world.finished.some((ball) => ball.end !== "wall" && ball.dir === "W" || ball.end === "rim"), "a closed door reflects a ball that crosses it");
assert(!wallHit.world.finished.some((ball) => ball.end === "wall"), "crossing a closed door does not destroy the ball");
assert(Solver.solve(wallBoard, { allowJinn: false }).histories.length === 0, "a reflected door bounce leaves no closed history");
const sideWallBoard = Boards.compileScene({
  id: "wall-side",
  name: "wall side",
  w: 8,
  h: 8,
  tMin: -2,
  tMax: 12,
  instances: [
    { id: "L", type: "ball", x: 4, y: 1, facing: "S" },
    { id: "A", type: "wall", x: 4, y: 3, facing: "E" },
    { id: "G", type: "target", x: 4, y: 6 },
  ],
});
const sideWall = Solver.realize(sideWallBoard, []);
assert(sideWall.world.finished.some((ball) => ball.end === "wall"), "a ball that runs parallel to a door is destroyed early");
const switchHit = Solver.buildCircuit(compiledSwitch, [
  { path: [{ t: 5, x: 4, y: 4 }] },
]);
assert(switchHit.level("S", 5) === 1, "a switch hit at t is high at t");
assert(switchHit.level("S", 4.5) === 1, "a switch hit at t is already high at t-0.5");
assert(switchHit.level("S", 4.49) === 0, "a switch hit at t is still low just before t-0.5");
const invertWallBoard = Boards.compileScene({
  id: "invert-wall",
  name: "invert wall",
  w: 8,
  h: 6,
  tMin: -2,
  tMax: 12,
  instances: [
    { id: "L", type: "ball", x: 1, y: 2, facing: "E" },
    { id: "A", type: "wall", x: 4, y: 2, meta: { invert: true } },
    { id: "G", type: "target", x: 6, y: 2 },
  ],
});
const invertWall = Solver.solve(invertWallBoard, { allowJinn: false });
assert(invertWall.histories.length === 1, "an inverted unwired wall stays inactive and lets the ball pass");
const doorBoard = Boards.compileScene({
  id: "wall-door",
  name: "wall door",
  w: 10,
  h: 6,
  tMin: -2,
  tMax: 16,
  instances: [
    { id: "L", type: "ball", x: 1, y: 2, facing: "E" },
    { id: "S", type: "switch", x: 2, y: 2, meta: { targets: ["A"] } },
    { id: "A", type: "wall", x: 4, y: 2 },
    { id: "G", type: "target", x: 6, y: 2 },
  ],
});
assert((doorBoard.cells[2][4].inputs || []).includes("S"), "a switch can wire a wall");
const door = Solver.solve(doorBoard, { allowJinn: false });
assert(door.histories.length === 1, "hitting a switch deactivates the wall so the ball can pass");

const basics = summarize("basics", Boards.basics(), false);
assert(basics.histories.length === 1, "basics should have one history");
if (basics.histories[0]) {
  const chain = Solver.followChain(basics.histories[0]);
  const jump = basics.histories[0].worldlines[0].jumps[0];
  console.log("  follow", chainText(basics.histories[0]));
  assert(chain[0].id === "L" && chain[0].lifeEnd === 6, "basics follow starts at the placed ball");
  assert(basics.histories[0].worldlines.find((line) => line.id === "L").points.some((p) => p.t === 0 && p.x === 1 && p.y === 4 && p.dir === "E"), "placed ball still anchors its t=0 pose");
  assert(chain[1] && chain[1].lifeStart === 12 && chain[1].end === "linked", "basics follow jumps time then closes at the target");
  assert(chain[1].successor === "L", "basics target restores the ball to its t=0 pose");
  assert(jump && jump.x === jump.to.x && jump.y === jump.to.y, "time portal keeps position");
  assert(basics.histories[0].groups.length === 1 && basics.histories[0].groups[0].kind === "launch" && basics.histories[0].groups[0].closed && basics.histories[0].groups[0].size === 2, "basics closes the launch-target loop");
  const history = basics.histories[0];
  const spawned = history.worldlines.find((line) => line.id === chain[1].id);
  assert(Solver.sampleHistory(history, 6).some((ball) => ball.id === "L"), "formal lifetime still includes the portal beat");
  assert(Solver.sampleHistory(history, 7).every((ball) => ball.id !== "L"), "formal lifetime still ends after the portal beat");
  const late = Solver.sampleVisualHistory(history, 6.4).find((ball) => ball.id === "L");
  const early = Solver.sampleVisualHistory(history, 11.6).find((ball) => ball.id === spawned.id);
  assert(late && late.alpha > 0 && late.alpha < 0.5, "probe remains briefly after the portal and is fading out");
  assert(early && early.alpha > 0 && early.alpha < 0.5, "successor appears briefly before its formal birth and is fading in");
  assert(!Solver.sampleVisualHistory(history, 6.6).some((ball) => ball.id === "L"), "placed ball is gone 0.5t after the portal");
  assert(!Solver.sampleVisualHistory(history, 11.4).some((ball) => ball.id === spawned.id), "successor is still absent 0.5t before birth");
  const placed = history.worldlines.find((line) => line.id === "L");
  assert(Solver.sampleVisualHistory(history, placed.lifeStart - 0.4).some((ball) => ball.id === "L"), "placed ball is created 0.5t before its reverse trail");
  assert(history.worldlines[0].origin && history.worldlines[0].origin.x === 1 && history.worldlines[0].origin.y === 4 && history.worldlines[0].origin.dir === "E", "placed ball records its t=0 pose");
  const before = Solver.sampleHistory(history, -1).find((ball) => ball.id === "L");
  assert(before && before.x === 0 && before.y === 4 && before.dir === "E", "at t=-1 the placed ball has walked in from behind the anchor");
  assert(!Solver.sampleHistory(history, -2).some((ball) => ball.id === "L"), "the reverse trail stops when the next step leaves the board");
}

const space = summarize("space", Boards.spaceGate(), false);
assert(space.histories.length === 1, "space board should have one history");
if (space.histories[0]) {
  const history = space.histories[0];
  const jump = history.worldlines[0].jumps[0];
  const chain = Solver.followChain(history);
  const atEnter = Solver.sampleHistory(history, 4);
  console.log("  follow", chainText(history));
  assert(history.worldlines.length === 1 && history.worldlines[0].id === "L", "space portal keeps one timeline");
  assert(chain.length === 1 && chain[0].id === "L" && chain[0].end === "linked" && chain[0].successor === "L", "space follow stays on the placed ball and closes at the target");
  assert(jump && jump.t === jump.to.t, "space portal keeps time");
  assert(jump && (jump.x !== jump.to.x || jump.y !== jump.to.y), "space portal changes position");
  assert(atEnter.length === 1 && atEnter[0].id === "L" && atEnter[0].x === 5 && atEnter[0].y === 7, "at t=4 the placed ball is already at B");
  const approach = Solver.sampleVisualHistory(history, 3.25).find((ball) => ball.id === "L");
  assert(approach && Math.abs(approach.y - 4) < 0.05 && approach.x > 4 && approach.x < 5, "before the fade the ball still walks east into A");
  const fadeIn = Solver.sampleVisualHistory(history, 3.75).find((ball) => ball.id === "L");
  assert(fadeIn && Math.abs(fadeIn.x - 4.75) < 0.08 && Math.abs(fadeIn.y - 4) < 0.08 && fadeIn.alpha > 0.2 && fadeIn.alpha < 0.8, "0.5t before the jump the ball fades into A's center");
  assert(!Solver.sampleVisualHistory(history, 4).some((ball) => ball.id === "L"), "at the jump beat the ball is invisible between the two centers");
  const fadeOut = Solver.sampleVisualHistory(history, 4.25).find((ball) => ball.id === "L");
  assert(fadeOut && Math.abs(fadeOut.x - 5.25) < 0.08 && Math.abs(fadeOut.y - 7) < 0.08 && fadeOut.alpha > 0.2 && fadeOut.alpha < 0.8, "0.5t after the jump the ball fades out of B's center");
}

const near = summarize("near", Boards.nearMiss(), false);
assert(near.histories.length === 1, "near miss should have one history");
if (near.histories[0]) {
  const alive0 = Solver.aliveTimelines(near.histories[0], 0);
  const aliveNeg = Solver.aliveTimelines(near.histories[0], -1);
  console.log("  alive t=0", alive0.map((l) => l.id + "[" + l.lifeStart + "," + l.lifeEnd + "]").join(", "));
  console.log("  alive t=-1", aliveNeg.map((l) => l.id + "[" + l.lifeStart + "," + l.lifeEnd + "]").join(", "));
  const chain = Solver.followChain(near.histories[0]);
  console.log("  follow", chainText(near.histories[0]));
  assert(chain[0].id === "L" && chain[0].lifeEnd === 9, "near follow starts at the placed ball");
  assert(chain[1] && chain[1].lifeStart === -14 && chain[1].end === "linked", "near follow jumps back in time");
}

const cause = summarize("cause", Boards.firstCause(), false);
assert(cause.histories.length === 2, "first cause should have two histories");
if (cause.histories[0]) {
  const chain = Solver.followChain(cause.histories[0]);
  console.log("  follow hist1", chainText(cause.histories[0]));
  assert(chain.length === 1 && chain[0].end === "linked" && chain[0].successor === "L", "cause direct history closes through the target");
}
if (cause.histories[1]) {
  const chain = Solver.followChain(cause.histories[1]);
  console.log("  follow hist2", chainText(cause.histories[1]));
  assert(chain[0].id === "L" && chain[0].lifeEnd === 10, "cause return history placed ball enters time portal");
  assert(chain[1] && chain[1].lifeStart === -14 && chain[1].end === "linked" && chain[1].successor === "L", "cause return history restores the same ball to its t=0 pose");
  assert(cause.histories[1].groups[0].closed && cause.histories[1].groups[0].size === 2, "cause return history is one closed launch group");
  assert(cause.histories[1].assumptions.length === 1, "the return history lists the portal-exit assumption");
  assert(cause.histories[0].assumptions.length === 0, "the straight-shot history needs no extra assumption");
}

const switched = summarize("switch", Boards.switchGate(), false);
assert(switched.histories.length === 1, "switch board should have one history");
if (switched.histories[0]) {
  const h = switched.histories[0];
  assert(h.circuit.S[2] === 0 && h.circuit.S[3] === 1, "switch toggles to high when hit");
  assert(h.worldlines[0].points.some((p) => p.x === 8 && p.y === 4), "opened mirror can be crossed");
  assert(h.worldlines[0].points.some((p) => p.x === 13 && p.y === 4), "switch opens the mirror onto the target line");
}
const triggered = summarize("trigger", Boards.triggerGate(), false);
assert(triggered.histories.length === 1, "trigger board should have one history");
if (triggered.histories[0]) {
  const h = triggered.histories[0];
  assert(h.circuit.P[3] === 1 && h.circuit.P[8] === 1 && h.circuit.P[9] === 0, "trigger holds high for n ticks");
  assert(h.worldlines.length === 1 && h.targetT === 12, "disabled time portal does not shift time");
}
const retriggerBoard = Boards.triggerGate();
const retrigger = Solver.buildCircuit(retriggerBoard, [
  { path: [{ t: 3, x: 4, y: 4 }, { t: 5, x: 4, y: 4 }] },
]);
assert(retrigger.level("P", 5) === 1 && retrigger.level("P", 10) === 1 && retrigger.level("P", 11) === 0, "retrigger refills n ticks instead of stacking");

const gfKill = Solver.realize(Boards.grandfather(), []);
assert(gfKill.reason !== "oscillation", "grandfather kill should stabilize instead of oscillating");
assert(
  (gfKill.world && gfKill.world.finished || []).some((ball) => ball.end === "grandfather"),
  "a return that would erase its own cause is destroyed"
);
const paradox = summarize("paradox", Boards.grandfather(), false);
assert(paradox.histories.length === 0, "grandfather without jinn should be paradox");
const rescued = summarize("paradox+jinn", Boards.grandfather(), true);
assert(rescued.histories.length === 1 && rescued.histories[0].jinnCount === 1, "jinn should rescue grandfather");
if (rescued.histories[0]) {
  const group = rescued.histories[0].groups.find((g) => g.kind === "jinn");
  assert(group && group.closed && group.size === 1, "single-line jinn is one closed group");
}
const jinnBoard = summarize("jinn board", Boards.jinnRescue(), true);
assert(jinnBoard.histories.length === 1 && jinnBoard.histories[0].jinnCount === 1, "placed jinn ball closes its own loop");
assert(Boards.jinnRescue().cells[7][5].type === "ball" && Boards.jinnRescue().cells[7][5].jinn, "jinn scene places the spirit as a ball");
if (jinnBoard.histories[0]) {
  const history = jinnBoard.histories[0];
  const launch = Solver.sampleHistory(history, -1).find((ball) => ball.id === "L");
  const spirit = Solver.sampleHistory(history, -1).find((ball) => ball.id === "J");
  assert(launch && launch.x === 0 && launch.y === 3 && launch.dir === "E", "at t=-1 the launch ball is one cell behind its anchor");
  assert(spirit && spirit.x === 5 && spirit.y === 8 && spirit.dir === "N", "at t=-1 the jinn ball is one cell behind its anchor");
  const spiritTurn = Solver.sampleHistory(history, -2).find((ball) => ball.id === "J");
  assert(spiritTurn && spiritTurn.x === 6 && spiritTurn.y === 8 && spiritTurn.dir === "W", "jinn reverse motion undoes the mirror behind the anchor");
}
const jinnOff = summarize("jinn board off", Boards.jinnRescue(), false);
assert(jinnOff.histories.length === 0, "jinn ball stays out when the toggle is off");
const twinOff = summarize("twin jinn=false", Boards.twinJinn(), false);
assert(twinOff.histories.length === 0, "twin loop without jinn should be paradox");
const twinOn = summarize("twin jinn=true", Boards.twinJinn(), true);
assert(twinOn.histories.length === 1 && twinOn.histories[0].jinnCount === 1, "twin jinn should rescue the board");
if (twinOn.histories[0]) {
  const group = twinOn.histories[0].groups.find((g) => g.kind === "jinn");
  assert(group && group.closed && group.size === 3, "twin jinn loop is anchored at t=0 and crosses two portals");
  assert(twinOn.histories[0].worldlines.filter((w) => w.groupId === group.id).every((w) => w.kind === "jinn"), "every timeline in a jinn group is marked jinn");
}

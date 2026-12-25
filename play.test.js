const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ctx = { console, globalThis: {} };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const file of ["physics.js", "components.js", "solver.js", "boards.js", "editor-core.js", "play-core.js"]) {
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx);
}

const { PlayCore, EditorCore, Boards, Solver } = ctx;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function levelById(id) {
  const hit = campaign.levels.find((item) => item.id === id);
  assert(hit, "missing campaign level " + id);
  return PlayCore.normalizeLevel(PlayCore.clone(hit));
}

function placeAll(level, spots) {
  spots.forEach((spot) => PlayCore.placePiece(level, spot.id, spot.x, spot.y));
}

const campaign = PlayCore.loadCampaignFromDisk(path.join(__dirname, "levels"), fs, path);
assert(campaign.chapters.length === 3, "campaign has three chapters");
assert(campaign.chapters[0].name === "基础", "chapter 1 is 基础");
assert(campaign.chapters[0].levels[0].id === "1-1-shot", "chapter 1 starts with emitter and target");
assert(campaign.chapters[1].levels.map((item) => item.lesson).join(",") === "多球,碰撞,空间传送门", "chapter 2 starts with multi-ball, collision, and space portals");
assert(campaign.chapters[2].levels[0].lesson === "时间传送门", "chapter 3 starts with time portals");
assert(
  campaign.chapters[0].levels.map((item) => item.id).join(",") === "1-1-shot,1-2-mirror,1-3-wall,1-4-switch,1-5-trigger",
  "chapter 1 teaches shot, mirror, wall, switch, trigger"
);
assert(campaign.levels.length === 11, "campaign lists every playable teaching level");
assert(campaign.chapters[2].levels[2].id === "3-3-cause", "chapter 3 ends with the first-cause door");
campaign.levels.forEach((item) => {
  assert(item.w === 7 && item.h === 9, item.id + " is a 7x9 table");
  const launcher = item.instances.find((inst) => inst.id === "L");
  assert(launcher && launcher.x === 2 && launcher.y === 4, item.id + " puts the main emitter at (2, 4)");
});

const solutions = {
  "1-1-shot": [],
  "1-2-mirror": [{ id: "M", x: 4, y: 4 }],
  "1-3-wall": [
    { id: "M", x: 3, y: 4 },
    { id: "M2", x: 3, y: 7 },
  ],
  "1-4-switch": [{ id: "S", x: 4, y: 4 }],
  "1-5-trigger": [{ id: "P", x: 4, y: 4 }],
  "2-1-twins": [
    { id: "G", x: 6, y: 4 },
    { id: "G2", x: 6, y: 6 },
  ],
  "2-2-collide": [
    { id: "G", x: 0, y: 4 },
    { id: "G2", x: 6, y: 4 },
  ],
  "2-3-space": [{ id: "G", x: 6, y: 7 }],
  "3-1-time": [{ id: "G", x: 6, y: 4 }],
  "3-2-time-gate": [{ id: "T", x: 4, y: 4 }],
  "3-3-cause": [{ id: "S", x: 5, y: 7 }],
};

campaign.levels.forEach((item) => {
  const complete = PlayCore.clone(item);
  complete.instances = (item.instances || []).concat(item.tray || []);
  complete.removed = [];
  delete complete.tray;
  delete complete.locked;
  assert(EditorCore.validate(complete).ok, item.id + " is valid before pieces are taken off");
  const level = levelById(item.id);
  const spots = solutions[item.id];
  assert(spots, "missing intended solution for " + item.id);
  if (!spots.length) {
    assert(PlayCore.judge(level).ok, item.id + " starts clear with nothing to place");
    return;
  }
  assert(!PlayCore.judge(level).ok, item.id + " starts unsolved");
  placeAll(level, spots);
  const assumed = item.id === "3-3-cause" ? [{ id: "R", kind: "ball", t: -10, x: 4, y: 6, dir: "S" }] : [];
  if (item.id === "3-3-cause") {
    assert(!PlayCore.judge(level).ok, "first-cause still needs an assumed return ball after the switch is placed");
  }
  const judged = PlayCore.judge(level, { assumptions: assumed });
  assert(judged.ok, item.id + " intended placement should clear: " + judged.message);
});

const mirrorFile = fs.readFileSync(path.join(__dirname, "levels", "1-2-mirror.json"), "utf8");
const turnScene = EditorCore.parseScene(mirrorFile);
assert(EditorCore.validate(turnScene).ok, "the complete mirror scene is valid before pieces are taken off");

const turn = levelById("1-2-mirror");
assert(!PlayCore.judge(turn).ok, "the first mirror level starts unsolved while pieces are still off the board");
PlayCore.placePiece(turn, "M", 4, 4);
PlayCore.rotatePiece(turn, "M");
assert(!PlayCore.judge(turn).ok, "a slash mirror turns the ball away from the target");
PlayCore.rotatePiece(turn, "M");
assert(PlayCore.judge(turn).ok, "putting the backslash mirror back clears the level");
assert(PlayCore.remaining(turn, "mirror") === 0, "placing the taken-off mirror empties the tray");

let lockedMove = false;
try {
  PlayCore.movePiece(turn, "L", 2, 5);
} catch (err) {
  lockedMove = true;
}
assert(lockedMove, "the main ball stays locked");

const causeLevel = JSON.parse(fs.readFileSync(path.join(__dirname, "levels", "3-3-cause.json"), "utf8"));
const causeBoard = Boards.compileScene(causeLevel);
const causeSolved = Solver.solve(causeBoard, { allowJinn: false });
assert(causeSolved.histories.length === 1, "the first-cause door kills the straight-shot history");
assert(causeSolved.histories[0].collisions === 1, "the remaining history is the outer-loop collision");

const two = levelById("1-3-wall");
assert(two.instances.some((inst) => inst.type === "wall" && inst.x === 5 && inst.y === 7), "wall level puts a wall beside the target");
PlayCore.placePiece(two, "M", 6, 4);
PlayCore.placePiece(two, "M2", 6, 7);
PlayCore.rotatePiece(two, "M2");
const eastHit = PlayCore.judge(two);
assert(!eastHit.ok, "entering the target from the walled side does not clear");
PlayCore.removePiece(two, "M");
PlayCore.removePiece(two, "M2");
PlayCore.placePiece(two, "M", 3, 4);
PlayCore.placePiece(two, "M2", 3, 7);
PlayCore.rotatePiece(two, "M2");
assert(PlayCore.judge(two).ok, "the target accepts the ball from the open west side");

const unsolvedMirror = levelById("1-2-mirror");
const previewUnsolved = PlayCore.preview(unsolvedMirror);
assert(previewUnsolved.history && previewUnsolved.history.worldlines.length, "unsolved levels still have a playable preview history");
assert(
  previewUnsolved.history.worldlines[0].points.some((p) => p.t === 2 && p.x === 4),
  "preview still traces the unsolved ball along the board"
);

const shot = levelById("1-1-shot");
const shotPreview = PlayCore.preview(shot);
assert(shotPreview.history && shotPreview.history.worldlines.length, "the first level previews without checking");
const pose = shotPreview.history.worldlines[0].points.find((p) => p.t === 2 && p.dir === "E");
assert(pose, "the first ball is still going east at t=2");
assert(
  PlayCore.judge(shot, { assumptions: [{ id: "A1", kind: "ball", t: pose.t, x: pose.x, y: pose.y, dir: pose.dir }] }).ok,
  "a ball assumption is satisfied when the closed history actually occupies that pose"
);
const bogusBall = PlayCore.judge(shot, {
  assumptions: [{ id: "A2", kind: "ball", t: 4, x: pose.x, y: pose.y, dir: "N" }],
});
assert(!bogusBall.ok, "a ball assumption fails when no such collision exists");

const wallLevel = levelById("1-3-wall");
PlayCore.placePiece(wallLevel, "M", 3, 4);
PlayCore.placePiece(wallLevel, "M2", 3, 7);
assert(PlayCore.judge(wallLevel).ok, "the wall level is clear before adding an activation assumption");
assert(
  !PlayCore.judge(wallLevel, { assumptions: [{ id: "A3", kind: "active", t: 0, x: 5, y: 7 }] }).ok,
  "an always-on door is not driven, so the activation assumption is not satisfied"
);
assert(
  !PlayCore.judge(wallLevel, { assumptions: [{ id: "A4", kind: "active", t: 0, x: 2, y: 5 }] }).ok,
  "an activation assumption on an empty cell is not satisfied"
);

const switchLevel = levelById("1-4-switch");
PlayCore.placePiece(switchLevel, "S", 4, 4);
assert(
  !PlayCore.judge(switchLevel, { assumptions: [{ id: "A5", kind: "active", t: 0, x: 5, y: 4 }] }).ok,
  "before the switch is hit, the mirror has not been driven"
);
assert(
  PlayCore.judge(switchLevel, { assumptions: [{ id: "A6", kind: "active", t: 10, x: 5, y: 4 }] }).ok,
  "after the switch, the mirror is in the driven (open) state"
);

const cause = levelById("3-3-cause");
const blocked = PlayCore.preview(cause);
assert(
  !blocked.history.worldlines[0].points.some((p) => p.x === 4 && p.y === 4),
  "without an assumption the first-cause ball does not pass the door"
);
const opened = PlayCore.preview(cause, [{ id: "A8", kind: "active", t: 1, x: 3, y: 4 }]);
assert(
  opened.history.worldlines[0].points.some((p) => p.x === 4 && p.y === 4 && p.dir === "E"),
  "assuming the door is driven at arrival lets the preview ball pass"
);
PlayCore.placePiece(cause, "S", 5, 7);
assert(!PlayCore.judge(cause).ok, "placing the outer switch is not enough without an assumed return");
assert(
  !PlayCore.judge(cause, { assumptions: [{ id: "A8", kind: "active", t: 1, x: 3, y: 4 }] }).ok,
  "an unearned door assumption does not close the first-cause loop"
);
assert(
  PlayCore.judge(cause, { assumptions: [{ id: "R", kind: "ball", t: -10, x: 4, y: 6, dir: "S" }] }).ok,
  "assuming the return ball at the time portal lets the low-level solver close first-cause"
);

const collidePreview = PlayCore.preview(shot, [{ id: "A7", kind: "ball", t: 4, x: pose.x, y: pose.y, dir: "W" }]);
assert(collidePreview.history, "a collision assumption still yields a preview");
assert(
  collidePreview.reports.some((row) => row.id === "A7" && !row.ok),
  "an injected collision partner is not itself a satisfied closed-loop occupant"
);

console.log("play core ok");

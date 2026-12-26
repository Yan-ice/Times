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
assert(campaign.chapters.length === 4, "campaign has four chapters");
assert(campaign.chapters[0].name === "基础", "chapter 1 is 基础");
assert(campaign.chapters[0].levels[0].id === "1-1-shot", "chapter 1 starts with emitter and target");
assert(campaign.chapters[1].levels.map((item) => item.lesson).join(",") === "多球,碰撞,空间传送门", "chapter 2 starts with multi-ball, collision, and space portals");
assert(campaign.chapters[2].levels.map((item) => item.lesson).join(",") === "时间传送门,时间传送门,平行时空,同步行动", "chapter 3 teaches time portals, parallel timelines, and synced action");
assert(
  campaign.chapters[3].name === "因果" &&
    campaign.chapters[3].levels.map((item) => item.id).join(",") === "4-1-help,4-2-paradox,4-3-cause",
  "chapter 4 is 因果: help, grandfather paradox, then first-cause"
);
assert(
  campaign.chapters[3].levels.map((item) => item.lesson).join(",") === "过去的帮助,祖父悖论,第一因",
  "chapter 4 lessons are 过去的帮助, 祖父悖论, then 第一因"
);
assert(
  campaign.chapters[0].levels.map((item) => item.id).join(",") === "1-1-shot,1-2-mirror,1-3-wall,1-4-switch,1-5-trigger",
  "chapter 1 teaches shot, mirror, wall, switch, trigger"
);
assert(campaign.levels.length === 15, "campaign lists every playable teaching level");
const launcherAt = {
  "2-2-collide": { x: 3, y: 4 },
  "3-1-time": { x: 1, y: 1 },
  "3-2-time-gate": { x: 1, y: 1 },
  "3-3-parallel": { x: 1, y: 2 },
  "3-4-sync": { x: 1, y: 1 },
};
campaign.levels.forEach((item) => {
  assert(item.w === 9 && item.h === 9, item.id + " is a 9x9 table");
  const launcher = item.instances.find((inst) => inst.id === "L");
  const pos = launcherAt[item.id] || { x: 1, y: 4 };
  assert(launcher && launcher.x === pos.x && launcher.y === pos.y, item.id + " puts the main emitter at (" + pos.x + ", " + pos.y + ")");
});

const solutions = {
  "1-1-shot": [],
  "1-2-mirror": [{ id: "M", x: 4, y: 4 }],
  "1-3-wall": [
    { id: "M", x: 3, y: 4 },
    { id: "M2", x: 3, y: 7 },
    { id: "M3", x: 7, y: 7 },
  ],
  "1-4-switch": [
    { id: "M2", x: 5, y: 2 },
    { id: "M4", x: 3, y: 2 },
  ],
  "1-5-trigger": [
    { id: "M3", x: 3, y: 2 },
    { id: "M4", x: 3, y: 4 },
  ],
  "2-1-twins": [
    { id: "G", x: 6, y: 4 },
    { id: "G2", x: 6, y: 6 },
  ],
  "2-2-collide": [
    { id: "G", x: 1, y: 4 },
    { id: "G2", x: 7, y: 4 },
  ],
  "2-3-space": [{ id: "M", x: 4, y: 4 }],
  "3-1-time": [{ id: "T", x: 3, y: 1 }],
  "3-2-time-gate": [{ id: "T", x: 4, y: 5 }],
  "3-3-parallel": [
    { id: "T", x: 2, y: 2 },
    { id: "T2", x: 4, y: 2 },
  ],
  "3-4-sync": [
    { id: "T", x: 3, y: 1 },
    { id: "T3", x: 5, y: 1 },
  ],
  "4-1-help": [{ id: "T", x: 4, y: 4 }],
  "4-2-paradox": [
    { id: "M", x: 7, y: 6 },
    { id: "M4", x: 4, y: 6 },
  ],
  "4-3-cause": [
    { id: "T", x: 5, y: 6 },
    { id: "M2", x: 7, y: 6 },
    { id: "M3", x: 7, y: 2 },
  ],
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
  const assumed =
    item.id === "4-3-cause"
      ? [{ id: "R", kind: "ball", t: -10, x: 5, y: 6, dir: "E" }]
      : item.id === "4-1-help"
        ? [{ id: "D", kind: "active", t: 1, x: 2, y: 4 }]
        : [];
  if (item.id === "4-3-cause") {
    assert(!PlayCore.judge(level).ok, "first-cause still needs an assumed return ball after the time portal is placed");
  }
  const judged = PlayCore.judge(level, { assumptions: assumed });
  assert(judged.ok, item.id + " intended placement should clear: " + judged.message);
});

const mirrorFile = fs.readFileSync(path.join(__dirname, "levels", "1-2-mirror.json"), "utf8");
const turnScene = EditorCore.parseScene(mirrorFile);
assert(EditorCore.validate(turnScene).ok, "the complete mirror scene is valid before pieces are taken off");

const turn = levelById("1-2-mirror");
assert(!PlayCore.judge(turn).ok, "the first mirror level starts unsolved while pieces are still off the board");
const trayMirror = (turn.tray || []).find((inst) => inst.id === "M");
assert(trayMirror, "the taken-off mirror starts in the tray");
const facing0 = trayMirror.facing;
PlayCore.rotatePiece(turn, "M");
assert(trayMirror.facing !== facing0, "campaign inventory pieces can be rotated before they are placed");
PlayCore.rotatePiece(turn, "M");
assert(trayMirror.facing === facing0, "rotating a tray mirror twice restores the original facing");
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

const causeLevel = JSON.parse(fs.readFileSync(path.join(__dirname, "levels", "4-3-cause.json"), "utf8"));
const causeBoard = Boards.compileScene(causeLevel);
const causeSolved = Solver.solveAdvanced(causeBoard, { allowJinn: false });
assert(causeSolved.histories.length === 1, "the first-cause door kills the straight-shot history");
assert(causeSolved.histories[0].collisions === 1, "the remaining history is the outer-loop collision");
assert(causeSolved.histories[0].assumptions.length === 1, "the advanced solver lists the return-ball assumption");
assert(
  causeSolved.histories[0].assumptions[0].kind === "ball" &&
    causeSolved.histories[0].assumptions[0].x === 5 &&
    causeSolved.histories[0].assumptions[0].y === 6 &&
    causeSolved.histories[0].assumptions[0].dir === "E",
  "the listed assumption is the time-portal exit going east"
);
const causeCheck = EditorCore.validate(causeLevel);
assert(causeCheck.ok && causeCheck.assumptions.length === 1, "workshop validation reports the same portal assumption");
const shotComplete = JSON.parse(fs.readFileSync(path.join(__dirname, "levels", "1-1-shot.json"), "utf8"));
const shotCheck = EditorCore.validate(shotComplete);
assert(shotCheck.ok && shotCheck.assumptions.length === 0, "a straight shot does not need extra assumptions");
const parallelComplete = JSON.parse(fs.readFileSync(path.join(__dirname, "levels", "3-3-parallel.json"), "utf8"));
const parallelCheck = EditorCore.validate(parallelComplete);
assert(parallelCheck.ok && parallelCheck.assumptions.length === 0, "the other lane's switch justifies opening A11, so no extra assumption is listed");
const causePlay = levelById("4-3-cause");
PlayCore.placePiece(causePlay, "T", 5, 6);
PlayCore.placePiece(causePlay, "M2", 7, 6);
PlayCore.placePiece(causePlay, "M3", 7, 2);
assert(
  PlayCore.judge(causePlay, { assumptions: causeSolved.histories[0].assumptions }).ok,
  "assumptions from the advanced solver close the campaign's low-level judge"
);

const two = levelById("1-3-wall");
assert(two.instances.some((inst) => inst.type === "wall" && inst.x === 4 && inst.y === 4), "wall level puts a closed door on the eastbound lane");
PlayCore.placePiece(two, "M", 6, 4);
PlayCore.placePiece(two, "M2", 6, 7);
PlayCore.placePiece(two, "M3", 7, 7);
assert(!PlayCore.judge(two).ok, "mirrors past the door still leave the eastbound lane blocked");
PlayCore.removePiece(two, "M");
PlayCore.removePiece(two, "M2");
PlayCore.removePiece(two, "M3");
PlayCore.placePiece(two, "M", 3, 4);
PlayCore.placePiece(two, "M2", 3, 7);
PlayCore.placePiece(two, "M3", 7, 7);
assert(PlayCore.judge(two).ok, "the three-mirror detour reaches the target from the south");

const unsolvedMirror = levelById("1-2-mirror");
const previewUnsolved = PlayCore.preview(unsolvedMirror);
assert(previewUnsolved.history && previewUnsolved.history.worldlines.length, "unsolved levels still have a playable preview history");
assert(
  previewUnsolved.history.worldlines[0].points.some((p) => p.t === 2 && p.x === 3),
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
PlayCore.placePiece(wallLevel, "M3", 7, 7);
assert(PlayCore.judge(wallLevel).ok, "the wall level is clear before adding an activation assumption");
assert(
  !PlayCore.judge(wallLevel, { assumptions: [{ id: "A3", kind: "active", t: 0, x: 4, y: 4 }] }).ok,
  "an always-on door is not driven, so the activation assumption is not satisfied"
);
assert(
  !PlayCore.judge(wallLevel, { assumptions: [{ id: "A4", kind: "active", t: 0, x: 2, y: 5 }] }).ok,
  "an activation assumption on an empty cell is not satisfied"
);

const switchLevel = levelById("1-4-switch");
PlayCore.placePiece(switchLevel, "M2", 5, 2);
PlayCore.placePiece(switchLevel, "M4", 3, 2);
assert(
  !PlayCore.judge(switchLevel, { assumptions: [{ id: "A5", kind: "active", t: 0, x: 5, y: 4 }] }).ok,
  "before the switch is hit, the mirror has not been driven"
);
assert(
  PlayCore.judge(switchLevel, { assumptions: [{ id: "A6", kind: "active", t: 10, x: 5, y: 4 }] }).ok,
  "after the switch, the mirror is in the driven (open) state"
);

const helpLevel = JSON.parse(fs.readFileSync(path.join(__dirname, "levels", "4-1-help.json"), "utf8"));
const helpCheck = EditorCore.validate(helpLevel);
assert(helpCheck.ok && helpCheck.assumptions.length === 0, "help-from-the-past is a closed loop once the time portal is on the table");
assert(
  helpLevel.removed.join(",") === "T" &&
    helpLevel.instances.filter((inst) => inst.type === "wall").length === 1 &&
    helpLevel.instances.filter((inst) => inst.type === "time").length === 1 &&
    helpLevel.instances.filter((inst) => inst.type === "switch").length === 1,
  "help-from-the-past is one door, one time portal, and one switch"
);
const helpPlay = levelById("4-1-help");
assert((helpPlay.tray || []).length === 1 && helpPlay.tray[0].id === "T", "the time portal starts in the tray");
assert(!PlayCore.judge(helpPlay, { assumptions: [{ id: "D", kind: "active", t: 1, x: 2, y: 4 }] }).ok, "assuming the door open is not enough while the time portal is still in the tray");
PlayCore.placePiece(helpPlay, "T", 4, 4);
assert(
  PlayCore.judge(helpPlay, { assumptions: [{ id: "D", kind: "active", t: 1, x: 2, y: 4 }] }).ok,
  "placing the time portal and assuming the door is driven at arrival clears help-from-the-past"
);

const paradoxFile = JSON.parse(fs.readFileSync(path.join(__dirname, "levels", "4-2-paradox.json"), "utf8"));
assert(EditorCore.validate(paradoxFile).ok, "grandfather with the extra mirrors is a closed history");
const paradoxPlay = levelById("4-2-paradox");
assert(
  (paradoxPlay.tray || []).map((item) => item.id).sort().join(",") === "M,M4",
  "the extra mirrors start in the tray"
);
assert(PlayCore.isLocked(paradoxPlay, "T"), "the original time portal stays locked");
assert(!PlayCore.judge(paradoxPlay).ok, "without the extra mirrors the colliding return is a paradox");
PlayCore.placePiece(paradoxPlay, "M", 7, 6);
PlayCore.placePiece(paradoxPlay, "M4", 4, 6);
assert(PlayCore.judge(paradoxPlay).ok, "placing the extra mirrors lets the return miss");

const cause = levelById("4-3-cause");
const blocked = PlayCore.preview(cause);
assert(
  !blocked.history.worldlines[0].points.some((p) => p.x === 3 && p.y === 4),
  "without an assumption the first-cause ball does not pass the door"
);
const opened = PlayCore.preview(cause, [{ id: "A8", kind: "active", t: 1, x: 2, y: 4 }]);
assert(
  opened.history.worldlines[0].points.some((p) => p.x === 3 && p.y === 4 && p.dir === "E"),
  "assuming the door is driven at arrival lets the preview ball pass"
);
PlayCore.placePiece(cause, "T", 5, 6);
PlayCore.placePiece(cause, "M2", 7, 6);
PlayCore.placePiece(cause, "M3", 7, 2);
assert(!PlayCore.judge(cause).ok, "placing the time portal is not enough without an assumed return");
assert(
  !PlayCore.judge(cause, { assumptions: [{ id: "A8", kind: "active", t: 1, x: 2, y: 4 }] }).ok,
  "an unearned door assumption does not close the first-cause loop"
);
assert(
  PlayCore.judge(cause, { assumptions: [{ id: "R", kind: "ball", t: -10, x: 5, y: 6, dir: "E" }] }).ok,
  "assuming the return ball at the time portal lets the low-level solver close first-cause"
);
assert(
  PlayCore.judge(cause, {
    assumptions: [
      { id: "D", kind: "active", t: 2, x: 2, y: 4 },
      { id: "B", kind: "ball", t: 2, x: 3, y: 4, dir: "S" },
    ],
  }).ok,
  "the visible t=2 south collision plus the door assumed open at that tick closes first-cause"
);
assert(
  !PlayCore.judge(cause, {
    assumptions: [
      { id: "D", kind: "active", t: 2, x: 2, y: 4 },
      { id: "B", kind: "ball", t: 2, x: 3, y: 4, dir: "N" },
    ],
  }).ok,
  "a northbound partner at t=2 knocks the launcher away from the time portal"
);

const collidePreview = PlayCore.preview(shot, [{ id: "A7", kind: "ball", t: 4, x: pose.x, y: pose.y, dir: "W" }]);
assert(collidePreview.history, "a collision assumption still yields a preview");
assert(
  collidePreview.reports.some((row) => row.id === "A7" && !row.ok),
  "an injected collision partner is not itself a satisfied closed-loop occupant"
);

console.log("play core ok");

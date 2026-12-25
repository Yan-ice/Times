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

const solutions = {
  "1-1-shot": [],
  "1-2-mirror": [{ id: "M", x: 8, y: 4 }],
  "1-3-wall": [
    { id: "M", x: 2, y: 2 },
    { id: "M2", x: 2, y: 7 },
  ],
  "1-4-switch": [{ id: "S", x: 4, y: 5 }],
  "1-5-trigger": [{ id: "P", x: 4, y: 5 }],
  "2-1-twins": [
    { id: "G", x: 12, y: 3 },
    { id: "G2", x: 12, y: 7 },
  ],
  "2-2-collide": [
    { id: "G", x: 1, y: 5 },
    { id: "G2", x: 13, y: 5 },
  ],
  "2-3-space": [{ id: "G", x: 12, y: 7 }],
  "3-1-time": [{ id: "G", x: 13, y: 5 }],
  "3-2-time-gate": [{ id: "T", x: 7, y: 5 }],
  "3-3-cause": [{ id: "S", x: 11, y: 9 }],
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
  const judged = PlayCore.judge(level);
  assert(judged.ok, item.id + " intended placement should clear: " + judged.message);
});

const mirrorFile = fs.readFileSync(path.join(__dirname, "levels", "1-2-mirror.json"), "utf8");
const turnScene = EditorCore.parseScene(mirrorFile);
assert(EditorCore.validate(turnScene).ok, "the complete mirror scene is valid before pieces are taken off");

const turn = levelById("1-2-mirror");
assert(!PlayCore.judge(turn).ok, "the first mirror level starts unsolved while pieces are still off the board");
PlayCore.placePiece(turn, "M", 8, 4);
PlayCore.rotatePiece(turn, "M");
assert(!PlayCore.judge(turn).ok, "a slash mirror turns the ball away from the target");
PlayCore.rotatePiece(turn, "M");
assert(PlayCore.judge(turn).ok, "putting the backslash mirror back clears the level");
assert(PlayCore.remaining(turn, "mirror") === 0, "placing the taken-off mirror empties the tray");

let lockedMove = false;
try {
  PlayCore.movePiece(turn, "L", 2, 4);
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
PlayCore.placePiece(two, "M", 10, 2);
PlayCore.placePiece(two, "M2", 10, 7);
PlayCore.rotatePiece(two, "M2");
const eastHit = PlayCore.judge(two);
assert(!eastHit.ok && eastHit.reason === "wall", "entering the target from the walled side hits the wall");
PlayCore.removePiece(two, "M");
PlayCore.removePiece(two, "M2");
PlayCore.placePiece(two, "M", 2, 2);
PlayCore.placePiece(two, "M2", 2, 7);
PlayCore.rotatePiece(two, "M2");
assert(PlayCore.judge(two).ok, "the target accepts the ball from the open west side");

console.log("play core ok");

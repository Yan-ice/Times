/* Self-consistent history solver.
 *
 * Lift the board from (x, y) into spacetime (x, y, t).
 * A time portal keeps (x, y, dir) and identifies t with t+dt(dir).
 * A space portal keeps t and moves the ball to the paired cell.
 * Visually, the ball fades into the entrance center over 0.5t, snaps to the
 * paired center, then fades out of that center over 0.5t.
 *
 * Two entry points:
 *   solveAssumed — campaign / low-level: trace only the player's assumptions.
 *   solve / solveAdvanced — workshop: search portal exits (hypSeeds).
 *   If a closed door reflects a ball back onto a switch, the circuit iterator
 *   can stick on that failed history. realize then retries with those doors
 *   forced open, and keeps the retry only when the resulting circuit actually
 *   drives them.
 *
 *   Grandfather rule: if a portal-born ball's collision or switch/trigger hit
 *   would change an earlier part of its own loop so that it never leaves the
 *   portal, the action is cancelled and that ball is destroyed.
 *
 * Code-level rule: a time portal destroys the ball object that entered, then
 * constructs a brand-new ball object at the shifted time. A space portal keeps
 * the same object and the same timeline; only the cell changes.
 */
(function (root) {
  const P = root.Physics;
  let ballSerial = 0;

  function isBallCell(cell) {
    return !!(cell && (cell.type === "ball" || cell.type === "launcher"));
  }

  function findBalls(board) {
    const balls = [];
    for (let y = 0; y < board.h; y++) {
      for (let x = 0; x < board.w; x++) {
        const c = board.cells[y][x];
        if (isBallCell(c)) {
          balls.push({
            id: c.id || "L" + (balls.length ? balls.length + 1 : ""),
            x,
            y,
            face: c.face || c.facing || "E",
            jinn: !!c.jinn,
          });
        }
      }
    }
    return balls;
  }

  function findLauncher(board) {
    return findBalls(board)[0] || null;
  }

  function findTarget(board) {
    for (let y = 0; y < board.h; y++) {
      for (let x = 0; x < board.w; x++) {
        const c = board.cells[y][x];
        if (c && c.type === "target") return { x, y, id: c.id || "G" };
      }
    }
    return null;
  }

  function restoreExit(origin) {
    return {
      portalId: "restore",
      ballId: origin.id,
      x: origin.x,
      y: origin.y,
      t: 0,
      dir: origin.dir,
      launch: true,
      restore: true,
    };
  }

  function launchExit(launcher) {
    return restoreExit({ id: launcher.id || "L", x: launcher.x, y: launcher.y, dir: launcher.face });
  }

  function leftTurn(dir) {
    return { E: "N", N: "W", W: "S", S: "E" }[dir];
  }
  function rightTurn(dir) {
    return { E: "S", S: "W", W: "N", N: "E" }[dir];
  }

  function applyLocalTurn(board, p, circuit) {
    const cell = P.cellAt(board, p.x, p.y);
    if (cell.type === "mirror" && circuit.activeAt(board, p.x, p.y, p.t)) {
      p.dir = P.reflectMirror(cell.kind || "slash", p.dir);
    } else if (cell.type === "windmill" && circuit.activeAt(board, p.x, p.y, p.t)) {
      p.dir = cell.turn === "left" ? leftTurn(p.dir) : rightTurn(p.dir);
    }
  }

  function defaultCircuit(board, forces) {
    const levels = {};
    (board.controllers || []).forEach((c) => {
      levels[c.id] = {};
      for (let t = board.tMin - 4; t <= board.tMax + 4; t++) levels[c.id][t] = c.initial || 0;
    });
    return wrapCircuit(levels, forces);
  }

  function wrapCircuit(levels, forces) {
    const forced = (forces || []).slice();
    return {
      levels,
      forces: forced,
      level(id, t) {
        const tick = P.circuitTick(t);
        if (!this.levels[id] || this.levels[id][tick] == null) return 0;
        return this.levels[id][tick];
      },
      active(board, id, t) {
        const dev = P.deviceById(board, id);
        return P.deviceIsActive(dev, (src) => this.level(src, t));
      },
      activeAt(board, x, y, t) {
        const tick = P.circuitTick(t);
        const dev = P.deviceAt(board, x, y);
        const forcedHere = forced.some((item) => item.x === x && item.y === y && Number(item.t) === tick);
        if (forcedHere && dev) {
          return P.deviceIsActive({ invert: !!dev.invert, inputs: ["_assume"] }, () => 1);
        }
        if (!dev) return true;
        return this.active(board, dev.id, t);
      },
      sig() {
        return JSON.stringify(this.levels);
      },
    };
  }

  function collectHits(board, finished) {
    const hits = {};
    (board.controllers || []).forEach((c) => {
      hits[c.id] = [];
    });
    for (const ball of finished) {
      ball.path.forEach((q) => {
        if (q.jump || q.kill) return;
        const ctrl = (board.controllers || []).find((c) => c.x === q.x && c.y === q.y);
        if (ctrl) hits[ctrl.id].push(q.t);
      });
    }
    return hits;
  }

  function buildCircuit(board, finished, forces) {
    const hits = collectHits(board, finished);
    const levels = {};
    const held = {};
    const highUntil = {};
    (board.controllers || []).forEach((c) => {
      levels[c.id] = {};
      held[c.id] = c.initial || 0;
      highUntil[c.id] = -Infinity;
    });

    for (let t = board.tMin - 4; t <= board.tMax + 4; t++) {
      const next = {};
      (board.controllers || []).forEach((c) => {
        next[c.id] = held[c.id];
      });
      for (let pass = 0; pass < (board.controllers || []).length + 2; pass++) {
        let changed = false;
        (board.controllers || []).forEach((c) => {
          const dev = P.deviceById(board, c.id) || c;
          const active = P.deviceIsActive(dev, (src) => (next[src] == null ? 0 : next[src]));
          const hit = active && hits[c.id].includes(t);
          let value = held[c.id];
          if (c.type === "switch") {
            if (hit) value = held[c.id] ? 0 : 1;
          } else if (c.type === "trigger") {
            const until = hit ? t + (c.n || 1) - 1 : highUntil[c.id];
            value = t <= until ? 1 : 0;
          }
          if (next[c.id] !== value) {
            next[c.id] = value;
            changed = true;
          }
        });
        if (!changed) break;
      }
      (board.controllers || []).forEach((c) => {
        const dev = P.deviceById(board, c.id) || c;
        const active = P.deviceIsActive(dev, (src) => (next[src] == null ? 0 : next[src]));
        const hit = active && hits[c.id].includes(t);
        if (c.type === "switch" && hit) held[c.id] = held[c.id] ? 0 : 1;
        if (c.type === "trigger" && hit) highUntil[c.id] = t + (c.n || 1) - 1;
        if (c.type === "trigger") held[c.id] = t <= highUntil[c.id] ? 1 : 0;
        levels[c.id][t] = held[c.id];
      });
    }
    return wrapCircuit(levels, forces);
  }

  function createBall(spec) {
    ballSerial += 1;
    return {
      id: spec.id || "ball" + ballSerial,
      kind: spec.kind,
      identity: spec.identity || spec.kind,
      born: spec.born || "ball",
      origin: spec.origin || null,
      justAnchored: !!spec.justAnchored,
      jinn: !!spec.jinn,
      x: spec.x,
      y: spec.y,
      dir: spec.dir,
      t: spec.t,
      trips: spec.trips || 0,
      justExited: !!spec.justExited,
      portalId: spec.portalId || null,
      alive: true,
      end: null,
      path: [],
      link: null,
      spawn: null,
    };
  }

  function destroyBall(ball, reason, extra) {
    ball.alive = false;
    ball.end = reason;
    if (extra) Object.assign(ball, extra);
    return ball;
  }

  function exitKey(portalId, t, dir) {
    return portalId + "@" + t + "@" + dir;
  }

  function jumpBall(ball, spawn) {
    ball.path.push({
      t: ball.t,
      x: ball.x,
      y: ball.y,
      dir: ball.dir,
      jump: true,
      kind: spawn.kind,
      to: {
        x: spawn.exit.x,
        y: spawn.exit.y,
        t: spawn.exit.t,
        portalId: spawn.exit.portalId,
        dir: spawn.exit.dir,
        launch: !!spawn.exit.launch,
        restore: !!spawn.exit.restore,
        ballId: spawn.exit.ballId || null,
      },
    });
    destroyBall(ball, spawn.kind, { spawn, trips: spawn.trips });
  }

  function traceBall(board, ball, collisionTable, circuit, kills) {
    const limit = (board.tMax - board.tMin + 10) * 6 + 50;
    let guard = 0;

    while (ball.alive && guard++ < limit) {
      if (ball.t < board.tMin - 4 || ball.t > board.tMax + 4) {
        destroyBall(ball, "horizon");
        break;
      }

      applyLocalTurn(board, ball, circuit);
      ball.path.push({ t: ball.t, x: ball.x, y: ball.y, dir: ball.dir });

      const anchor = findBalls(board).find(
        (item) =>
          (board.allowJinn || !item.jinn) &&
          item.x === ball.x &&
          item.y === ball.y &&
          item.face === ball.dir
      );
      if (anchor && !ball.justAnchored && ball.born !== "hyp" && ball.t === 0) {
        const origin = { id: anchor.id, x: anchor.x, y: anchor.y, dir: anchor.face };
        ball.origin = origin;
        ball.identity = anchor.id;
        ball.path.pop();
        ball.path.push({
          t: ball.t,
          x: ball.x,
          y: ball.y,
          dir: ball.dir,
          jump: true,
          kind: "anchor",
          to: {
            portalId: "restore",
            ballId: origin.id,
            t: 0,
            x: origin.x,
            y: origin.y,
            dir: origin.dir,
            launch: true,
            restore: true,
          },
        });
        destroyBall(ball, "linked");
        ball.link = {
          portalId: "restore",
          ballId: origin.id,
          t: 0,
          x: origin.x,
          y: origin.y,
          dir: origin.dir,
          launch: true,
          restore: true,
        };
        break;
      }
      ball.justAnchored = false;

      const cell = P.cellAt(board, ball.x, ball.y);
      const cellActive = circuit.activeAt(board, ball.x, ball.y, ball.t);
      if (cell.type === "drain" && cellActive) {
        destroyBall(ball, "drain");
        break;
      }
      if (cell.type === "wall") {
        if (P.doorParallel(cell.facing, ball.dir)) {
          destroyBall(ball, "wall");
          break;
        }
        if (cellActive) {
          ball.dir = P.DIRS[ball.dir].opp;
        }
      }
      if (cell.type === "target" && cellActive) {
        const target = findTarget(board);
        if (!target || !ball.origin) {
          destroyBall(ball, "target");
          break;
        }
        jumpBall(ball, {
          kind: "target",
          fromBallId: ball.id,
          identity: ball.identity,
          ballKind: ball.kind,
          origin: ball.origin,
          trips: ball.trips,
          enter: { portalId: target.id, x: target.x, y: target.y, t: ball.t, dir: ball.dir },
          exit: restoreExit(ball.origin),
        });
        break;
      }

      const timePortal = P.timePortalAt(board, ball.x, ball.y);
      if (timePortal && !ball.justExited && cellActive) {
        const shift = P.timePortalShift(timePortal, ball.dir);
        if (shift === null) {
          ball.dir = P.DIRS[ball.dir].opp;
          ball.t += 1;
          continue;
        }
        if (ball.trips + 1 > board.maxTrips) {
          destroyBall(ball, "trip-limit");
          break;
        }
        const exitT = ball.t + shift;
        jumpBall(ball, {
          kind: "time",
          fromBallId: ball.id,
          identity: ball.identity,
          ballKind: ball.kind,
          trips: ball.trips + 1,
          origin: ball.origin,
          jinn: ball.jinn,
          enter: { portalId: timePortal.id, x: timePortal.x, y: timePortal.y, t: ball.t, dir: ball.dir },
          exit: {
            portalId: timePortal.id,
            x: timePortal.x,
            y: timePortal.y,
            t: exitT,
            dir: ball.dir,
          },
        });
        break;
      }

      const spacePortal = P.spacePortalAt(board, ball.x, ball.y);
      if (spacePortal && !ball.justExited && cellActive) {
        const pair = P.spacePortalById(board, spacePortal.pair);
        ball.path.push({
          t: ball.t,
          x: ball.x,
          y: ball.y,
          dir: ball.dir,
          jump: true,
          kind: "space",
          to: { x: pair.x, y: pair.y, t: ball.t, portalId: pair.id, dir: ball.dir },
        });
        ball.x = pair.x;
        ball.y = pair.y;
        ball.justExited = true;
        ball.portalId = pair.id;
        continue;
      }

      if (kills && kills.has(grandfatherKey(ball, ball.t, ball.x, ball.y))) {
        const last = ball.path[ball.path.length - 1];
        if (last && last.t === ball.t && last.x === ball.x && last.y === ball.y) last.kill = true;
        destroyBall(ball, "grandfather");
        break;
      }

      const rec = collisionTable.get(P.key(ball.t, ball.x, ball.y));
      if (rec) {
        if (ball.dir === rec.in0) ball.dir = rec.out0;
        else if (ball.dir === rec.in1) ball.dir = rec.out1;
      }

      ball.justExited = false;
      const d = P.DIRS[ball.dir];
      const nx = ball.x + d.dx;
      const ny = ball.y + d.dy;

      if (!P.inBounds(board, nx, ny)) {
        if (board.rim === "reflect") {
          ball.dir = P.DIRS[ball.dir].opp;
          ball.t += 1;
          continue;
        }
        destroyBall(ball, "rim");
        break;
      }
      const nextCell = P.cellAt(board, nx, ny);
      if (nextCell.type === "wall" && P.doorParallel(nextCell.facing, ball.dir)) {
        destroyBall(ball, "wall");
        break;
      }
      const nextTime = P.timePortalAt(board, nx, ny);
      if (
        nextTime &&
        circuit.activeAt(board, nx, ny, ball.t + 1) &&
        P.timePortalShift(nextTime, ball.dir) === null
      ) {
        ball.dir = P.DIRS[ball.dir].opp;
        ball.t += 1;
        continue;
      }

      ball.x = nx;
      ball.y = ny;
      ball.t += 1;
    }

    if (guard >= limit) destroyBall(ball, "loop-limit");
    return ball;
  }

  function occupy(balls) {
    const occ = new Map();
    for (const ball of balls) {
      ball.path.forEach((q, idx) => {
        if (q.jump || q.kill) return;
        const k = P.key(q.t, q.x, q.y);
        if (!occ.has(k)) occ.set(k, []);
        occ.get(k).push({ id: ball.id, dir: q.dir, idx, t: q.t, x: q.x, y: q.y });
      });
    }
    return occ;
  }

  function applyExtraOccupants(occ, extras) {
    (extras || []).forEach((item, i) => {
      const k = P.key(item.t, item.x, item.y);
      if (!occ.has(k)) occ.set(k, []);
      const list = occ.get(k);
      if (list.some((other) => other.dir === item.dir)) return;
      list.push({
        id: item.id || "assume" + i,
        dir: item.dir,
        idx: -1,
        t: item.t,
        x: item.x,
        y: item.y,
        assumed: true,
      });
    });
    return occ;
  }

  function meetingsFromOcc(occ) {
    const table = new Map();
    let overflow = false;
    for (const [k, list] of occ) {
      if (list.length > 2) overflow = true;
      if (list.length === 2) {
        const out = P.collide(list[0].dir, list[1].dir);
        if (!out) {
          overflow = true;
          continue;
        }
        table.set(k, {
          in0: list[0].dir,
          in1: list[1].dir,
          out0: out[0],
          out1: out[1],
        });
      }
    }
    return { table, overflow };
  }

  function sameTable(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, va] of a) {
      const vb = b.get(k);
      if (!vb || va.in0 !== vb.in0 || va.in1 !== vb.in1) return false;
    }
    return true;
  }

  function grandfatherKey(ball, t, x, y) {
    const exit = birthExit(ball);
    if (exit) return ["p", exit.portalId, exit.t, exit.dir, t, x, y].join("@");
    return ["id", ball.id, t, x, y].join("@");
  }

  function birthExit(ball) {
    const first = ((ball && ball.path) || []).find((q) => !q.jump);
    if (!first || !ball.portalId) return null;
    return { portalId: ball.portalId, t: first.t, x: first.x, y: first.y, dir: first.dir };
  }

  function pathHasPortalExit(path, exit) {
    if (!exit) return false;
    return (path || []).some(
      (q) =>
        q.jump &&
        q.kind === "time" &&
        q.to &&
        q.to.portalId === exit.portalId &&
        q.to.t === exit.t &&
        q.to.x === exit.x &&
        q.to.y === exit.y &&
        q.to.dir === exit.dir
    );
  }

  function poseAt(ball, t, x, y) {
    return ((ball && ball.path) || []).find((q) => !q.jump && q.t === t && q.x === x && q.y === y) || null;
  }

  function ghostFrom(board, x, y, dir, t, circuit) {
    return followGhost(
      board,
      {
        id: "ghost-cause",
        kind: "ghost",
        x: x,
        y: y,
        dir: dir,
        t: t,
      },
      circuit
    );
  }

  function collisionBlocksCause(board, born, partner, t, x, y, circuit, bornDir) {
    const exit = birthExit(born);
    if (!exit || !partner) return false;
    const pose = poseAt(partner, t, x, y);
    if (!pose) return false;
    const incoming = pose.dir;
    const other = bornDir || (poseAt(born, t, x, y) || {}).dir;
    if (!other) return false;
    if (!pathHasPortalExit(ghostFrom(board, x, y, incoming, t, circuit), exit)) return false;
    const bounced = P.collide(incoming, other);
    if (!bounced) return false;
    return !pathHasPortalExit(ghostFrom(board, x, y, bounced[0], t, circuit), exit);
  }

  function stripControllerHits(finished, ballId, board) {
    return (finished || []).map((ball) => {
      if (ball.id !== ballId) return ball;
      return {
        path: (ball.path || []).filter((q) => {
          if (q.jump || q.kill) return true;
          return !(board.controllers || []).some((c) => c.x === q.x && c.y === q.y);
        }),
      };
    });
  }

  function firstControllerHit(ball, board) {
    return ((ball && ball.path) || []).find((q) => {
      if (q.jump || q.kill) return false;
      return (board.controllers || []).some((c) => c.x === q.x && c.y === q.y);
    }) || null;
  }

  function switchHitBlocksCause(board, born, finished, circuit, forceActive) {
    const exit = birthExit(born);
    const hit = firstControllerHit(born, board);
    if (!exit || !hit) return null;
    const without = buildCircuit(board, stripControllerHits(finished, born.id, board), forceActive);
    const launchers = findBalls(board).filter((item) => board.allowJinn || !item.jinn);
    for (const launcher of launchers) {
      const seed = {
        id: launcher.id,
        kind: "ball",
        identity: launcher.id,
        origin: { id: launcher.id, x: launcher.x, y: launcher.y, dir: launcher.face },
        x: launcher.x,
        y: launcher.y,
        dir: launcher.face,
        t: 0,
      };
      const withHit = pathHasPortalExit(followGhost(board, seed, circuit), exit);
      const noHit = pathHasPortalExit(followGhost(board, seed, without), exit);
      if (noHit && !withHit) return hit;
    }
    return null;
  }

  function detectGrandfatherKills(board, finished, occ, circuit, forceActive, have) {
    const found = [];
    const seen = have || new Set();
    for (const [, list] of occ || []) {
      if (!list || list.length !== 2) continue;
      const balls = list.map((item) => (finished || []).find((ball) => ball.id === item.id));
      for (let i = 0; i < 2; i++) {
        const born = balls[i];
        const partner = balls[1 - i];
        if (!born || born.born !== "time" || !partner) continue;
        const pose = list[i];
        const key = grandfatherKey(born, pose.t, pose.x, pose.y);
        if (seen.has(key)) continue;
        if (collisionBlocksCause(board, born, partner, pose.t, pose.x, pose.y, circuit, pose.dir)) {
          found.push(key);
          seen.add(key);
        }
      }
    }
    (finished || []).forEach((ball) => {
      if (!ball || ball.born !== "time") return;
      const hit = switchHitBlocksCause(board, ball, finished, circuit, forceActive);
      if (!hit) return;
      const key = grandfatherKey(ball, hit.t, hit.x, hit.y);
      if (seen.has(key)) return;
      found.push(key);
      seen.add(key);
    });
    return found;
  }

  function originFromIdentity(finished, identity) {
    const members = finished.filter((ball) => ball.identity === identity);
    for (const ball of members) {
      const hit = (ball.path || []).find((q) => !q.jump && q.t === 0);
      if (hit) return { id: identity, x: hit.x, y: hit.y, dir: hit.dir };
    }
    let earliest = null;
    members.forEach((ball) => {
      const first = (ball.path || []).find((q) => !q.jump);
      if (!first) return;
      if (!earliest || first.t < earliest.t) earliest = first;
    });
    if (!earliest) return null;
    return { id: identity, x: earliest.x, y: earliest.y, dir: earliest.dir };
  }

  function sameOrigin(a, b) {
    return !!(a && b && a.id === b.id && a.x === b.x && a.y === b.y && a.dir === b.dir);
  }

  function refreshOrigins(finished, hypSeeds, origins) {
    let changed = false;
    hypSeeds.forEach((seed, i) => {
      const body = finished.find((ball) => ball.id === "hyp" + i);
      if (!body) return;
      const linker = finished.find(
        (ball) => ball.link && ball.link.portalId === seed.portalId && ball.link.t === seed.t && ball.link.dir === seed.dir
      );
      if (!linker) return;
      const next =
        linker.identity === body.identity
          ? originFromIdentity(finished, body.identity)
          : linker.origin;
      if (!next) return;
      if (!sameOrigin(origins[body.identity], next)) {
        origins[body.identity] = next;
        changed = true;
      }
      finished.forEach((ball) => {
        if (ball.identity === body.identity) ball.origin = next;
      });
    });
    return changed;
  }

  function spawnFromPortal(spec) {
    return createBall({
      kind: spec.ballKind,
      identity: spec.identity,
      born: "time",
      origin: spec.origin || null,
      jinn: !!spec.jinn,
      x: spec.exit.x,
      y: spec.exit.y,
      dir: spec.exit.dir,
      t: spec.exit.t,
      trips: spec.trips,
      justExited: true,
      portalId: spec.exit.portalId,
    });
  }

  function collectDoorBounces(board, finished) {
    const found = [];
    const seen = new Set();
    (finished || []).forEach((ball) => {
      const pts = (ball.path || []).filter((p) => !p.jump);
      pts.forEach((p, i) => {
        const cell = P.cellAt(board, p.x, p.y);
        if (!cell || cell.type !== "wall" || !P.doorCrossing(cell.facing, p.dir)) return;
        const next = pts[i + 1];
        if (!next || next.dir !== P.DIRS[p.dir].opp) return;
        const key = p.t + "," + p.x + "," + p.y;
        if (seen.has(key)) return;
        seen.add(key);
        found.push({ t: p.t, x: p.x, y: p.y });
      });
    });
    return found;
  }

  function forceJustified(board, circuit, item) {
    const live = circuit && circuit.level ? circuit : wrapCircuit(circuit || {}, []);
    const dev = P.deviceAt(board, item.x, item.y);
    if (!dev) return false;
    const wanted = P.deviceIsActive({ invert: !!dev.invert, inputs: ["_assume"] }, () => 1);
    const actual = P.deviceIsActive(dev, (src) => live.level(src, item.t));
    return actual === wanted;
  }

  function uniqueForces(next, existing) {
    const have = new Set((existing || []).map((item) => Number(item.t) + "," + item.x + "," + item.y));
    return (next || []).filter((item) => {
      const key = Number(item.t) + "," + item.x + "," + item.y;
      if (have.has(key)) return false;
      have.add(key);
      return true;
    });
  }

  function bounceRetry(board, hypSeeds, opts, forceActive, packed, finished) {
    if (packed.ok || (opts && opts.noBounceRetry)) return packed;
    const extra = uniqueForces(collectDoorBounces(board, finished), forceActive);
    if (!extra.length) return packed;
    const retryOpts = Object.assign({}, opts, { noBounceRetry: true });
    const retry = realize(board, hypSeeds, Object.assign({}, retryOpts, { forceActive: (forceActive || []).concat(extra) }));
    if (!retry.ok) return packed;
    const live = retry.world && retry.world.circuit;
    const keep = extra.filter((item) => forceJustified(board, live, item));
    if (keep.length === extra.length) return retry;
    if (!keep.length) return packed;
    const retry2 = realize(board, hypSeeds, Object.assign({}, retryOpts, { forceActive: (forceActive || []).concat(keep) }));
    if (!retry2.ok) return packed;
    const live2 = retry2.world && retry2.world.circuit;
    if (keep.every((item) => forceJustified(board, live2, item))) return retry2;
    return packed;
  }

  function realize(board, hypSeeds, opts) {
    P.indexBoard(board);
    hypSeeds = hypSeeds || [];
    opts = opts || {};
    const extraOccupants = opts.extraOccupants || [];
    const forceActive = opts.forceActive || [];
    const placed = findBalls(board).filter((ball) => board.allowJinn || !ball.jinn);
    if (!placed.length) return { ok: false, reason: "no-ball" };

    const hypByExit = new Map();
    const assumeByPose = new Map();
    hypSeeds.forEach((s, i) => {
      hypByExit.set(exitKey(s.portalId, s.t, s.dir), i);
      assumeByPose.set([s.t, s.x, s.y, s.dir].join(","), i);
    });
    const origins = {};
    placed.forEach((ball) => {
      origins[ball.id] = { id: ball.id, x: ball.x, y: ball.y, dir: ball.face };
    });

    let circuit = defaultCircuit(board, forceActive);
    const seeds = placed
      .map((ball) =>
        createBall({
          id: ball.id,
          kind: "ball",
          identity: ball.id,
          born: "ball",
          origin: origins[ball.id],
          justAnchored: true,
          jinn: !!ball.jinn,
          x: ball.x,
          y: ball.y,
          dir: ball.face,
          t: 0,
        })
      )
      .concat(
        hypSeeds.map((s, i) =>
          createBall({
            id: "hyp" + i,
            kind: "hyp",
            identity: "hyp" + i,
            born: "hyp",
            origin: origins["hyp" + i] || null,
            x: s.x,
            y: s.y,
            dir: s.dir,
            t: s.t,
            justExited: true,
            portalId: s.portalId,
          })
        )
      );

    let collisionTable = new Map();
    let finished = [];
    let stable = false;
    const kills = new Set();

    for (let iter = 0; iter < 40; iter++) {
      const queue = seeds.map((s) =>
        createBall({
          id: s.id,
          kind: s.kind,
          identity: s.identity,
          born: s.born,
          origin: origins[s.identity] || s.origin || null,
          justAnchored: !!s.justAnchored,
          jinn: !!s.jinn,
          x: s.x,
          y: s.y,
          dir: s.dir,
          t: s.t,
          trips: s.trips,
          justExited: s.justExited,
          portalId: s.portalId,
        })
      );
      finished = [];
      const spawned = new Set();
      let guard = 0;

      while (queue.length && guard++ < 80) {
        const ball = traceBall(board, queue.shift(), collisionTable, circuit, kills);
        finished.push(ball);
        if (!ball.spawn) continue;

        if (ball.spawn.kind === "target") {
          ball.end = "linked";
          ball.link = {
            portalId: "restore",
            ballId: ball.origin.id,
            t: 0,
            x: ball.origin.x,
            y: ball.origin.y,
            dir: ball.origin.dir,
            launch: true,
            restore: true,
          };
          continue;
        }

        const exit = ball.spawn.exit;
        const tag = exitKey(exit.portalId, exit.t, exit.dir);
        const poseTag = [exit.t, exit.x, exit.y, exit.dir].join(",");
        const seedIndex = hypByExit.has(tag) ? hypByExit.get(tag) : assumeByPose.get(poseTag);
        if (seedIndex != null) {
          const seed = hypSeeds[seedIndex];
          ball.end = "linked";
          ball.link = {
            portalId: seed.portalId,
            t: seed.t,
            dir: seed.dir,
            x: seed.x,
            y: seed.y,
          };
          continue;
        }
        if (spawned.has(tag)) continue;
        spawned.add(tag);
        queue.push(spawnFromPortal(ball.spawn));
      }

      const occ = occupy(finished);
      applyExtraOccupants(occ, extraOccupants);
      const meet = meetingsFromOcc(occ);
      if (meet.overflow) {
        return failWorld(board, finished, hypSeeds, meet.table, circuit, "overflow", true);
      }
      const nextCircuit = buildCircuit(board, finished, forceActive);
      const extraKills = detectGrandfatherKills(board, finished, occ, nextCircuit, forceActive, kills);
      extraKills.forEach((key) => kills.add(key));
      const originsChanged = refreshOrigins(finished, hypSeeds, origins);
      if (
        !originsChanged &&
        !extraKills.length &&
        sameTable(collisionTable, meet.table) &&
        circuit.sig() === nextCircuit.sig()
      ) {
        stable = true;
        collisionTable = meet.table;
        circuit = nextCircuit;
        break;
      }
      collisionTable = meet.table;
      circuit = nextCircuit;
    }

    if (!stable) {
      return bounceRetry(
        board,
        hypSeeds,
        opts,
        forceActive,
        failWorld(board, finished, hypSeeds, collisionTable, circuit, "oscillation", true),
        finished
      );
    }

    return bounceRetry(
      board,
      hypSeeds,
      opts,
      forceActive,
      validate(board, finished, hypSeeds, collisionTable, circuit),
      finished
    );
  }

  const DIR_NAME = { E: "东", S: "南", W: "西", N: "北" };

  function assumptionText(item) {
    const where = "t=" + item.t + " · (" + item.x + "," + item.y + ")";
    if (item.kind === "active") return where + " · 方块被驱动";
    let line = where + " · 小球向" + (DIR_NAME[item.dir] || item.dir);
    if (item.role === "jinn") line += " · 时间精灵";
    else if (item.role === "return") line += " · 返回的自己";
    return line;
  }

  function historyAssumptions(history) {
    if (!history) return [];
    const seeds = history.hypSeeds || [];
    const justified = history.justified || [];
    return seeds.map((seed, i) => {
      const role = justified[i] && justified[i].role;
      const item = {
        id: "H" + i,
        kind: "ball",
        t: seed.t,
        x: seed.x,
        y: seed.y,
        dir: seed.dir,
        portalId: seed.portalId,
        role: role || "hyp",
      };
      item.text = assumptionText(item);
      return item;
    });
  }

  function packHistory(board, finished, hypSeeds, collisionTable, circuit) {
    hypSeeds = hypSeeds || [];
    collisionTable = collisionTable || new Map();
    const justified = [];
    for (let i = 0; i < hypSeeds.length; i++) {
      const seed = hypSeeds[i];
      const body = finished.find((w) => w.id === "hyp" + i);
      const linker = finished.find(
        (w) => w.link && w.link.portalId === seed.portalId && w.link.t === seed.t && w.link.dir === seed.dir
      );
      if (body && linker) {
        const role = linker.id === "hyp" + i ? "jinn" : "return";
        justified.push({ role, linker: linker.id });
      } else {
        justified.push(null);
      }
    }

    const worldlines = finished.map((ball) => {
      let kind = ball.kind;
      if (ball.kind === "hyp") {
        const j = justified[Number(String(ball.id).replace("hyp", ""))];
        kind = j ? (j.role === "jinn" ? "jinn" : "return") : "hyp";
      }
      const points = (ball.path || []).filter((q) => !q.jump).map((q) => ({ t: q.t, x: q.x, y: q.y, dir: q.dir }));
      return {
        id: ball.id,
        kind,
        lineage: ball.identity,
        identity: ball.id,
        born: ball.born,
        originId: ball.origin ? ball.origin.id : ball.identity,
        origin: ball.origin || null,
        jinnBall: !!ball.jinn,
        end: ball.end,
        lifeStart: points.length ? points[0].t : ball.t,
        lifeEnd: points.length ? points[points.length - 1].t : ball.t,
        points,
        jumps: (ball.path || []).filter((q) => q.jump),
        successor: null,
      };
    });

    worldlines.forEach((line) => {
      const jump = line.jumps.find((item) => item.kind === "time" || item.kind === "target" || item.kind === "anchor") || null;
      if (!jump || !jump.to) return;
      const next =
        worldlines.find(
          (other) =>
            other.points[0] &&
            other.points[0].t === jump.to.t &&
            other.points[0].x === jump.to.x &&
            other.points[0].y === jump.to.y &&
            (!jump.to.ballId || other.originId === jump.to.ballId)
        ) ||
        worldlines.find(
          (other) =>
            (jump.kind === "target" || jump.kind === "anchor") &&
            other.originId === (jump.to.ballId || line.originId) &&
            other.points.some((p) => p.t === jump.to.t && p.x === jump.to.x && p.y === jump.to.y)
        );
      if (next) line.successor = next.id;
    });

    const groups = buildGroups(worldlines);
    if (circuit) worldlines.forEach((line) => prependReverseTrail(board, line, circuit));
    const scored = worldlines.filter(
      (w) => w.kind !== "jinn" && w.end === "linked" && w.jumps.some((jump) => jump.to && jump.to.restore)
    );
    const hit = scored[0] ? scored[0].points[scored[0].points.length - 1] : null;
    const packed = {
      jinnCount: (groups || []).filter((g) => g.kind === "jinn").length,
      collisions: collisionTable.size,
      targetT: hit ? hit.t : null,
      balls: finished.map((b) => ({ id: b.id, born: b.born, end: b.end, identity: b.identity })),
      worldlines,
      groups,
      justified,
      hypSeeds: (hypSeeds || []).map((seed) => ({
        portalId: seed.portalId,
        t: seed.t,
        x: seed.x,
        y: seed.y,
        dir: seed.dir,
      })),
      circuit: circuit && circuit.levels ? circuit.levels : {},
      world: { finished, circuit },
    };
    packed.assumptions = historyAssumptions(packed);
    return packed;
  }

  function failWorld(board, finished, hypSeeds, collisionTable, circuit, reason, paradox) {
    const packed = packHistory(board, finished, hypSeeds, collisionTable, circuit);
    packed.ok = false;
    packed.reason = reason;
    packed.paradox = !!paradox;
    return packed;
  }

  function validate(board, finished, hypSeeds, collisionTable, circuit) {
    const packed = packHistory(board, finished, hypSeeds, collisionTable, circuit);

    for (const ball of finished) {
      if (ball.end === "trip-limit" || ball.end === "loop-limit" || ball.end === "horizon") {
        return failWorld(board, finished, hypSeeds, collisionTable, circuit, ball.end, false);
      }
    }

    for (let i = 0; i < hypSeeds.length; i++) {
      const seed = hypSeeds[i];
      const body = finished.find((w) => w.id === "hyp" + i);
      if (!body) return failWorld(board, finished, hypSeeds, collisionTable, circuit, "missing-hyp", false);
      const linker = finished.find(
        (w) => w.link && w.link.portalId === seed.portalId && w.link.t === seed.t && w.link.dir === seed.dir
      );
      if (!linker) return failWorld(board, finished, hypSeeds, collisionTable, circuit, "unjustified-exit", false);
    }

    if (finished.some((ball) => ball.end === "unlinked-launch")) {
      return failWorld(board, finished, hypSeeds, collisionTable, circuit, "unlinked-launch", false);
    }

    const placed = findBalls(board).filter((ball) => board.allowJinn || !ball.jinn);
    for (const ball of placed) {
      const group = packed.groups.find((item) => item.timelineIds.some((id) => {
        const line = packed.worldlines.find((w) => w.id === id);
        return line && line.originId === ball.id;
      }));
      if (!group || !group.closed) {
        return failWorld(board, finished, hypSeeds, collisionTable, circuit, "ball-missed", false);
      }
    }

    packed.ok = true;
    packed.reason = "consistent";
    return packed;
  }

  function buildGroups(worldlines) {
    const byId = new Map(worldlines.map((line) => [line.id, line]));
    const parent = {};
    worldlines.forEach((line) => {
      parent[line.id] = line.id;
    });
    function find(id) {
      if (parent[id] !== id) parent[id] = find(parent[id]);
      return parent[id];
    }
    function union(a, b) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    }
    worldlines.forEach((line) => {
      if (line.successor && byId.has(line.successor)) union(line.id, line.successor);
    });

    const buckets = new Map();
    worldlines.forEach((line) => {
      const root = find(line.id);
      if (!buckets.has(root)) buckets.set(root, []);
      buckets.get(root).push(line.id);
    });

    const groups = [];
    let launchSerial = 0;
    let jinnSerial = 0;
    for (const ids of buckets.values()) {
      const members = ids.map((id) => byId.get(id));
      const closed =
        ids.some((id) => {
          let cur = id;
          const seen = new Set();
          while (cur && !seen.has(cur)) {
            seen.add(cur);
            const line = byId.get(cur);
            cur = line ? line.successor : null;
          }
          return !!(cur && ids.includes(cur));
        });
      const hasLaunch = members.some(
        (line) =>
          !line.jinnBall &&
          (line.born === "ball" || line.born === "launch" || line.kind === "ball" || line.kind === "probe")
      );
      let kind = "open";
      if (closed && !hasLaunch) kind = "jinn";
      else if (hasLaunch) kind = "launch";
      else if (members.some((line) => line.kind === "return")) kind = "return";
      const id = kind === "jinn" ? "J" + ++jinnSerial : "L" + ++launchSerial;
      const timelineIds = orderGroupIds(ids, byId);
      timelineIds.forEach((lineId) => {
        const line = byId.get(lineId);
        line.groupId = id;
        if (kind === "jinn") line.kind = "jinn";
      });
      groups.push({
        id,
        kind,
        closed,
        timelineIds,
        size: timelineIds.length,
      });
    }
    groups.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "launch" ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    return groups;
  }

  function orderGroupIds(ids, byId) {
    const set = new Set(ids);
    let start = ids[0];
    for (const id of ids) {
      const hasPred = ids.some((other) => other !== id && byId.get(other).successor === id);
      if (!hasPred) {
        start = id;
        break;
      }
    }
    const ordered = [];
    const seen = new Set();
    let cur = start;
    while (cur && set.has(cur) && !seen.has(cur)) {
      ordered.push(cur);
      seen.add(cur);
      cur = byId.get(cur).successor;
    }
    ids.forEach((id) => {
      if (!seen.has(id)) ordered.push(id);
    });
    return ordered;
  }

  function followGhost(board, seed, circuit) {
    const path = [];
    let ball = createBall(seed);
    let hops = 0;
    const live = circuit || defaultCircuit(board);
    while (ball && hops++ < board.maxTrips + 4) {
      ball = traceBall(board, ball, new Map(), live);
      path.push(...ball.path);
      if (!ball.spawn || ball.spawn.kind === "target") break;
      ball = spawnFromPortal(ball.spawn);
    }
    return path;
  }

  function naiveProbePath(board) {
    const balls = findBalls(board);
    if (!balls.length) return [];
    P.indexBoard(board);
    const path = [];
    balls.forEach((ball) => {
      path.push(
        ...followGhost(board, {
          id: ball.id,
          kind: "ball",
          identity: ball.id,
          origin: { id: ball.id, x: ball.x, y: ball.y, dir: ball.face },
          x: ball.x,
          y: ball.y,
          dir: ball.face,
          t: 0,
        }).filter((q) => !q.jump)
      );
    });
    return path;
  }

  function candidateExits(board, finished, hypSeeds, circuit) {
    const occupied = new Set();
    const addPath = (path) => {
      for (const q of path) {
        if (!q.jump) occupied.add(q.x + "," + q.y + "," + q.t);
      }
    };
    if (finished && finished.length) {
      for (const ball of finished) addPath(ball.path);
    } else {
      addPath(naiveProbePath(board));
    }

    const existing = new Set(hypSeeds.map((s) => exitKey(s.portalId, s.t, s.dir)));
    const forced = new Set();
    if (finished) {
      for (const ball of finished) {
        if (!ball.spawn || ball.spawn.kind !== "time") continue;
        const exit = ball.spawn.exit;
        const child = finished.find((other) => {
          const first = ((other && other.path) || []).find((q) => !q.jump);
          return !!(
            first &&
            exit &&
            first.t === exit.t &&
            first.x === exit.x &&
            first.y === exit.y &&
            first.dir === exit.dir
          );
        });
        if (child && child.end === "grandfather") continue;
        forced.add(exitKey(exit.portalId, exit.t, exit.dir));
      }
    }

    const out = [];
    for (const portal of board.timePortals) {
      for (const dir of P.timePortalDirs(portal)) {
        for (let t = board.tMin; t <= board.tMax; t++) {
          const tag = exitKey(portal.id, t, dir);
          if (existing.has(tag) || forced.has(tag)) continue;
          const ghostPath = followGhost(
            board,
            {
              id: "ghost",
              kind: "ghost",
              x: portal.x,
              y: portal.y,
              dir,
              t,
              justExited: true,
              portalId: portal.id,
            },
            circuit
          );
          const hits = ghostPath.some((q) => !q.jump && occupied.has(q.x + "," + q.y + "," + q.t));
          const loops = ghostPath.some(
            (q) => q.jump && q.to && q.to.portalId === portal.id && q.to.t === t && q.to.dir === dir
          );
          if (hits || loops) {
            out.push({ portalId: portal.id, x: portal.x, y: portal.y, dir, t });
          }
        }
      }
    }
    return out;
  }

  function pathSig(history) {
    return history.worldlines
      .map(
        (w) =>
          w.kind +
          ":" +
          w.points.map((q) => q.t + "/" + q.x + "/" + q.y + "/" + q.dir).join(">")
      )
      .sort()
      .join("|");
  }

  function historyHasPose(history, t, x, y, dir) {
    return !!(
      history &&
      (history.worldlines || []).some((line) =>
        (line.points || []).some((p) => p.t === t && p.x === x && p.y === y && (!dir || p.dir === dir))
      )
    );
  }

  function assumptionInputs(assumptions, board) {
    const hypSeeds = [];
    const forceActive = [];
    const extraOccupants = [];
    (assumptions || []).forEach((item, i) => {
      if (item.kind === "ball") {
        const seed = {
          portalId: "assume:" + (item.id || i),
          t: Number(item.t),
          x: Number(item.x),
          y: Number(item.y),
          dir: item.dir,
          assumed: true,
        };
        extraOccupants.push({
          id: item.id || "assume" + i,
          t: seed.t,
          x: seed.x,
          y: seed.y,
          dir: seed.dir,
        });
        if (!board || P.timePortalAt(board, seed.x, seed.y)) hypSeeds.push(seed);
      } else if (item.kind === "active") {
        forceActive.push({ t: Number(item.t), x: Number(item.x), y: Number(item.y) });
      }
    });
    return { hypSeeds, forceActive, extraOccupants };
  }

  function realizeAssumed(board, assumptions) {
    const { hypSeeds, forceActive, extraOccupants } = assumptionInputs(assumptions, board);
    const naive = realize(board, [], { forceActive, extraOccupants });
    const needed = hypSeeds.filter((seed) => !historyHasPose(naive, seed.t, seed.x, seed.y, seed.dir));
    if (!needed.length) return naive;
    return realize(board, needed, { forceActive, extraOccupants });
  }

  function solveAssumed(board, assumptions, options) {
    P.indexBoard(board);
    board.allowJinn = !!(options && options.allowJinn);
    return realizeAssumed(board, assumptions);
  }

  function solve(board, options) {
    P.indexBoard(board);
    const allowJinn = !!(options && options.allowJinn);
    board.allowJinn = allowJinn;
    const maxHistories = (options && options.maxHistories) || 40;
    const maxSeeds = (options && options.maxSeeds) || 3;
    const maxRealizations = (options && options.maxRealizations) || 2500;
    const histories = [];
    const seen = new Set();
    let realizations = 0;
    let sawParadox = false;

    const queue = [[]];
    const seenSeeds = new Set([""]);

    while (queue.length && histories.length < maxHistories && realizations < maxRealizations) {
      const hypSeeds = queue.shift();
      realizations++;
      const result = realize(board, hypSeeds);
      if (result.paradox) sawParadox = true;
      if (result.ok && (allowJinn || result.jinnCount === 0)) {
        const sig = pathSig(result);
        if (!seen.has(sig)) {
          seen.add(sig);
          result.signature = sig;
          histories.push(result);
        }
      }
      if (hypSeeds.length >= maxSeeds) continue;
      const finished = result.world && result.world.finished;
      const liveCircuit = result.world && result.world.circuit ? wrapCircuit(result.world.circuit.levels || result.circuit || {}) : defaultCircuit(board);
      const cands = candidateExits(board, finished, hypSeeds, result.ok ? wrapCircuit(result.circuit) : liveCircuit);
      for (const c of cands) {
        const next = hypSeeds.concat([c]);
        const key = next
          .map((s) => s.portalId + "@" + s.t + "@" + s.dir)
          .sort()
          .join(",");
        if (seenSeeds.has(key)) continue;
        seenSeeds.add(key);
        queue.push(next);
      }
    }
    histories.sort((a, b) => {
      if (a.jinnCount !== b.jinnCount) return a.jinnCount - b.jinnCount;
      if (a.collisions !== b.collisions) return a.collisions - b.collisions;
      return (a.targetT || 0) - (b.targetT || 0);
    });

    return {
      histories,
      paradox: histories.length === 0,
      searchedParadox: sawParadox,
      realizations,
    };
  }

  const VISUAL_PAD = 0.5;

  function timelineAlive(line, t) {
    return t >= line.lifeStart && t <= line.lifeEnd;
  }

  function visualAlive(line, t) {
    return t >= line.lifeStart - VISUAL_PAD && t <= line.lifeEnd + VISUAL_PAD;
  }

  function clamp01(x) {
    return Math.max(0, Math.min(1, x));
  }

  function visualAlpha(line, t) {
    if (!visualAlive(line, t)) return 0;
    const fadeIn = clamp01((t - (line.lifeStart - VISUAL_PAD)) / (VISUAL_PAD * 2));
    const fadeOut = clamp01((line.lifeEnd + VISUAL_PAD - t) / (VISUAL_PAD * 2));
    return Math.min(fadeIn, fadeOut);
  }

  function visualPoints(line) {
    const out = [];
    for (const q of line.points) {
      if (out.length && out[out.length - 1].t === q.t) {
        const prev = out[out.length - 1];
        if (prev.x === q.x && prev.y === q.y) out[out.length - 1] = q;
        else out.push(q);
      } else {
        out.push(q);
      }
    }
    return out;
  }

  function spaceJumpAt(line, t) {
    let best = null;
    let bestDist = Infinity;
    (line.jumps || []).forEach((jump) => {
      if (jump.kind !== "space" || !jump.to) return;
      if (t < jump.t - VISUAL_PAD || t > jump.t + VISUAL_PAD) return;
      const dist = Math.abs(t - jump.t);
      if (dist < bestDist) {
        best = jump;
        bestDist = dist;
      }
    });
    return best;
  }

  function spaceWarpPose(jump, t) {
    const T = jump.t;
    const din = P.DIRS[jump.dir] || { dx: 0, dy: 0 };
    const dout = P.DIRS[(jump.to && jump.to.dir) || jump.dir] || din;
    if (t < T) {
      const u = clamp01((t - (T - VISUAL_PAD)) / VISUAL_PAD);
      const x0 = jump.x - VISUAL_PAD * din.dx;
      const y0 = jump.y - VISUAL_PAD * din.dy;
      return {
        x: x0 + (jump.x - x0) * u,
        y: y0 + (jump.y - y0) * u,
        dir: jump.dir,
        alpha: 1 - u,
      };
    }
    if (t > T) {
      const u = clamp01((t - T) / VISUAL_PAD);
      const x1 = jump.to.x + VISUAL_PAD * dout.dx;
      const y1 = jump.to.y + VISUAL_PAD * dout.dy;
      return {
        x: jump.to.x + (x1 - jump.to.x) * u,
        y: jump.to.y + (y1 - jump.to.y) * u,
        dir: jump.to.dir || jump.dir,
        alpha: u,
      };
    }
    return {
      x: jump.to.x,
      y: jump.to.y,
      dir: jump.to.dir || jump.dir,
      alpha: 0,
    };
  }

  const REPULSE_RADIUS = 0.5;

  function linearPose(line, t) {
    const points = visualPoints(line);
    if (!points.length) return null;
    const first = points[0];
    const last = points[points.length - 1];
    if (t <= first.t) {
      const dir = P.DIRS[first.dir] || { dx: 0, dy: 0 };
      const dt = t - first.t;
      return { x: first.x + dir.dx * dt, y: first.y + dir.dy * dt, dir: first.dir };
    }
    if (t >= last.t) {
      const dir = P.DIRS[last.dir] || { dx: 0, dy: 0 };
      const dt = t - last.t;
      return { x: last.x + dir.dx * dt, y: last.y + dir.dy * dt, dir: last.dir };
    }
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (a.t === b.t) continue;
      if (a.t <= t && b.t >= t) {
        const span = Math.max(0.0001, b.t - a.t);
        const u = (t - a.t) / span;
        return {
          x: a.x + (b.x - a.x) * u,
          y: a.y + (b.y - a.y) * u,
          dir: u < 1 ? a.dir : b.dir,
        };
      }
    }
    return { x: last.x, y: last.y, dir: last.dir };
  }

  function stepDir(a, b) {
    if (b.x > a.x) return "E";
    if (b.x < a.x) return "W";
    if (b.y > a.y) return "S";
    if (b.y < a.y) return "N";
    return a.dir;
  }

  function collisionTurns(history, line) {
    if (!history) return [];
    const points = visualPoints(line);
    const turns = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (b.t !== a.t + 1) continue;
      const outDir = stepDir(a, b);
      if (outDir === a.dir) continue;
      const met = history.worldlines.some((other) => {
        if (other.id === line.id) return false;
        return visualPoints(other).some((q) => q.t === a.t && q.x === a.x && q.y === a.y);
      });
      if (met) turns.push({ t: a.t, x: a.x, y: a.y, inDir: a.dir, outDir });
    }
    return turns;
  }

  function shortSweep(a0, a1) {
    let sweep = a1 - a0;
    while (sweep <= -Math.PI) sweep += Math.PI * 2;
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    return sweep;
  }

  function quarterArc(turn, u) {
    const din = P.DIRS[turn.inDir];
    const dout = P.DIRS[turn.outDir];
    const radius = REPULSE_RADIUS;
    const cx = turn.x - radius * din.dx + radius * dout.dx;
    const cy = turn.y - radius * din.dy + radius * dout.dy;
    const sx = turn.x - radius * din.dx;
    const sy = turn.y - radius * din.dy;
    const ex = turn.x + radius * dout.dx;
    const ey = turn.y + radius * dout.dy;
    const a0 = Math.atan2(sy - cy, sx - cx);
    const sweep = shortSweep(a0, Math.atan2(ey - cy, ex - cx));
    const angle = a0 + sweep * u;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
      dir: u < 0.5 ? turn.inDir : turn.outDir,
    };
  }

  function reverseArc(turn, u) {
    const din = P.DIRS[turn.inDir];
    const side = P.DIRS[{ E: "S", S: "W", W: "N", N: "E" }[turn.inDir]];
    const px = turn.x - REPULSE_RADIUS * din.dx;
    const py = turn.y - REPULSE_RADIUS * din.dy;
    const reach = 0.72;
    const bulge = 0.38;
    const hx = px + din.dx * reach + side.dx * bulge;
    const hy = py + din.dy * reach + side.dy * bulge;
    const omu = 1 - u;
    return {
      x: omu * omu * omu * px + 3 * omu * omu * u * hx + 3 * omu * u * u * hx + u * u * u * px,
      y: omu * omu * omu * py + 3 * omu * omu * u * hy + 3 * omu * u * u * hy + u * u * u * py,
      dir: u < 0.5 ? turn.inDir : turn.outDir,
    };
  }

  function poseOnLine(line, t, history) {
    const turn = collisionTurns(history, line).find(
      (item) => t >= item.t - REPULSE_RADIUS && t <= item.t + REPULSE_RADIUS
    );
    if (!turn) return linearPose(line, t);
    const u = (t - (turn.t - REPULSE_RADIUS)) / (REPULSE_RADIUS * 2);
    if (P.DIRS[turn.inDir].opp === turn.outDir) return reverseArc(turn, u);
    return quarterArc(turn, u);
  }

  function sampleTimeline(line, t) {
    if (!timelineAlive(line, t) || !line.points.length) return null;
    let hit = null;
    for (const q of line.points) {
      if (q.t === t) hit = q;
    }
    if (hit) return { id: line.id, kind: line.kind, x: hit.x, y: hit.y, dir: hit.dir };
    for (let i = 0; i < line.points.length - 1; i++) {
      const a = line.points[i];
      const b = line.points[i + 1];
      if (a.t <= t && b.t >= t) {
        return { id: line.id, kind: line.kind, x: a.x, y: a.y, dir: a.dir };
      }
    }
    const last = line.points[line.points.length - 1];
    return { id: line.id, kind: line.kind, x: last.x, y: last.y, dir: last.dir };
  }

  function sampleVisualTimeline(line, t, history) {
    if (!visualAlive(line, t) || !line.points.length) return null;
    const warp = spaceJumpAt(line, t);
    if (warp) {
      const pose = spaceWarpPose(warp, t);
      if (!pose || pose.alpha <= 0.01) return null;
      return {
        id: line.id,
        kind: line.kind,
        x: pose.x,
        y: pose.y,
        dir: pose.dir,
        alpha: pose.alpha * visualAlpha(line, t),
      };
    }
    const pose = poseOnLine(line, t, history);
    if (!pose) return null;
    return {
      id: line.id,
      kind: line.kind,
      x: pose.x,
      y: pose.y,
      dir: pose.dir,
      alpha: visualAlpha(line, t),
    };
  }

  function reverseBlocked(cell, board, x, y, t, circuit) {
    if (!cell || cell.type === "rim" || cell.type === "time" || cell.type === "space" || cell.type === "drain" || cell.type === "target") {
      return true;
    }
    if (cell.type === "wall") {
      return circuit ? circuit.activeAt(board, x, y, t) : true;
    }
    return false;
  }

  function undoLocalTurn(board, x, y, outDir, t, circuit) {
    const cell = P.cellAt(board, x, y);
    const active = circuit ? circuit.activeAt(board, x, y, t) : true;
    if (cell.type === "mirror" && active) {
      const kind = cell.kind || cell.facing || "slash";
      const dirs = ["E", "N", "W", "S"];
      for (let i = 0; i < dirs.length; i++) {
        if (P.reflectMirror(kind, dirs[i]) === outDir) return dirs[i];
      }
    }
    if (cell.type === "windmill" && active) {
      return cell.turn === "left" ? rightTurn(outDir) : leftTurn(outDir);
    }
    return outDir;
  }

  function prependReverseTrail(board, line, circuit) {
    if (!line || line.born !== "ball" || !line.points.length) return;
    const start = line.points[0];
    if (start.t !== 0) return;
    const trail = [];
    let x = start.x;
    let y = start.y;
    let dir = start.dir;
    let t = start.t;
    const guardMax = Math.abs(board.tMin) + board.w + board.h + 8;
    for (let guard = 0; guard < guardMax && t - 1 >= board.tMin; guard++) {
      const vel = P.DIRS[dir];
      if (!vel) break;
      const px = x - vel.dx;
      const py = y - vel.dy;
      if (!P.inBounds(board, px, py)) break;
      const prevT = t - 1;
      const cell = P.cellAt(board, px, py);
      if (reverseBlocked(cell, board, px, py, prevT, circuit)) break;
      trail.push({ t: prevT, x: px, y: py, dir: dir });
      dir = undoLocalTurn(board, px, py, dir, prevT, circuit);
      x = px;
      y = py;
      t = prevT;
    }
    if (!trail.length) return;
    trail.reverse();
    line.points = trail.concat(line.points);
    line.lifeStart = line.points[0].t;
  }

  function sampleHistory(history, t) {
    const balls = [];
    for (const line of history.worldlines) {
      const ball = sampleTimeline(line, t);
      if (ball) balls.push(ball);
    }
    return balls;
  }

  function sampleVisualHistory(history, t) {
    const balls = [];
    if (!history) return balls;
    for (const line of history.worldlines) {
      const ball = sampleVisualTimeline(line, t, history);
      if (ball && ball.alpha > 0.01) balls.push(ball);
    }
    return balls;
  }

  function aliveTimelines(history, t) {
    return history.worldlines.filter((line) => timelineAlive(line, t));
  }

  function aliveVisualTimelines(history, t) {
    return history.worldlines.filter((line) => visualAlive(line, t));
  }

  function sampleCircuit(history, t) {
    const out = [];
    if (!history || !history.circuit) return out;
    Object.keys(history.circuit).forEach((id) => {
      const row = history.circuit[id];
      out.push({ id, level: row[t] == null ? 0 : row[t] });
    });
    return out;
  }

  function followChain(history) {
    const chain = [];
    if (!history) return chain;
    let id = (history.worldlines.find((w) => w.born === "ball") || history.worldlines[0] || {}).id;
    const seen = new Set();
    while (id && !seen.has(id)) {
      seen.add(id);
      const line = history.worldlines.find((w) => w.id === id);
      if (!line) break;
      chain.push({
        id: line.id,
        kind: line.kind,
        lifeStart: line.lifeStart,
        lifeEnd: line.lifeEnd,
        end: line.end,
        successor: line.successor || null,
        jump: line.jumps.find((item) => item.kind === "time" || item.kind === "target") || line.jumps[0] || null,
      });
      id = line.successor;
    }
    return chain;
  }

  root.Solver = {
    solve,
    solveAdvanced: solve,
    realize,
    packHistory,
    realizeAssumed,
    solveAssumed,
    assumptionText,
    historyAssumptions,
    sampleHistory,
    sampleVisualHistory,
    sampleVisualTimeline,
    aliveTimelines,
    aliveVisualTimelines,
    timelineAlive,
    visualAlive,
    visualAlpha,
    VISUAL_PAD,
    followChain,
    sampleCircuit,
    buildGroups,
    findLauncher,
    findBalls,
    findTarget,
    pathSig,
    createBall,
    destroyBall,
    buildCircuit,
  };
})(typeof window !== "undefined" ? window : globalThis);

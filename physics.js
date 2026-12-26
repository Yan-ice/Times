/* Discrete optical-table physics.
 * Space is a 2D grid; time is an integer beat. A ball moves one cell per beat.
 *
 * Time portal: a single cell with one open axis. Passing along that axis
 * keeps the trajectory and only shifts the ball's time. The opposite
 * direction applies the opposite shift. Closed sides bounce.
 *
 * Space portal: a paired cell. Entering one mouth instantly moves the ball
 * to the other mouth. Time does not change, and the same object continues.
 *
 * A placed ball records that ball's pose at t=0: cell and facing.
 * The game keeps each ball's initial pose. Entering an active target
 * restores that ball to its own initial pose at t=0.
 *
 * A ball marker is not a controllable component. Every other placed
 * component is controllable and active-low: low level = activated,
 * high level = deactivated. Switches and triggers output levels to any
 * number of components. A hit at integer t is already high from t-0.5.
 * meta.invert flips that polarity: the default state is deactivated,
 * and a high level activates the component.
 *
 * A door (type wall) is a horizontal or vertical line. Crossing it is
 * checked on arrival: an active door reflects, an inactive door lets
 * the ball through. Approaching parallel to the line destroys the ball
 * before it enters the cell.
 */
(function (root) {
  const DIRS = {
    E: { dx: 1, dy: 0, opp: "W" },
    W: { dx: -1, dy: 0, opp: "E" },
    S: { dx: 0, dy: 1, opp: "N" },
    N: { dx: 0, dy: -1, opp: "S" },
  };

  const MIRROR_SLASH = { E: "N", N: "E", W: "S", S: "W" }; // /
  const MIRROR_BACKSLASH = { E: "S", S: "E", W: "N", N: "W" }; // \
  const CONTROLLABLE = {
    target: true,
    drain: true,
    wall: true,
    mirror: true,
    time: true,
    space: true,
    switch: true,
    trigger: true,
  };

  function key(t, x, y) {
    return t + "," + x + "," + y;
  }

  function inBounds(board, x, y) {
    return x >= 0 && y >= 0 && x < board.w && y < board.h;
  }

  function cellAt(board, x, y) {
    if (!inBounds(board, x, y)) return { type: "rim" };
    return board.cells[y][x] || { type: "empty" };
  }

  function timePortalAt(board, x, y) {
    return (board.timePortals || []).find((p) => p.x === x && p.y === y) || null;
  }

  function timePortalById(board, id) {
    return (board.timePortals || []).find((p) => p.id === id) || null;
  }

  function spacePortalAt(board, x, y) {
    return (board.spacePortals || []).find((p) => p.x === x && p.y === y) || null;
  }

  function spacePortalById(board, id) {
    return (board.spacePortals || []).find((p) => p.id === id) || null;
  }

  function deviceAt(board, x, y) {
    return (board.devices || []).find((d) => d.x === x && d.y === y) || null;
  }

  function deviceById(board, id) {
    return (board.devices || []).find((d) => d.id === id) || null;
  }

  function controllerById(board, id) {
    return (board.controllers || []).find((c) => c.id === id) || null;
  }

  function timePortalDirs(portal) {
    return portal.axis === "NS" ? ["N", "S"] : ["E", "W"];
  }

  function timePortalShift(portal, dir) {
    if (portal.axis === "NS") {
      if (dir === "S") return portal.dt;
      if (dir === "N") return -portal.dt;
      return null;
    }
    if (dir === "E") return portal.dt;
    if (dir === "W") return -portal.dt;
    return null;
  }

  function reflectMirror(kind, dir) {
    return kind === "slash" ? MIRROR_SLASH[dir] : MIRROR_BACKSLASH[dir];
  }

  function circuitTick(t) {
    return Math.floor(Number(t) + 0.5);
  }

  function doorAxis(facing) {
    return facing === "N" || facing === "S" ? "EW" : "NS";
  }

  function doorCrossing(facing, dir) {
    const axis = doorAxis(facing);
    if (axis === "NS") return dir === "E" || dir === "W";
    return dir === "N" || dir === "S";
  }

  function doorParallel(facing, dir) {
    return !doorCrossing(facing, dir);
  }

  function collide(dirA, dirB) {
    if (dirA === dirB) return null;
    if (DIRS[dirA].opp === dirB) {
      return [DIRS[dirA].opp, DIRS[dirB].opp];
    }
    return [dirB, dirA];
  }

  function cloneBoard(board) {
    return JSON.parse(JSON.stringify(board));
  }

  function makeEmptyBoard(w, h, opts) {
    const cells = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) row.push({ type: "empty" });
      cells.push(row);
    }
    return {
      w,
      h,
      cells,
      timePortals: [],
      spacePortals: [],
      controllers: [],
      devices: [],
      rim: (opts && opts.rim) || "absorb",
      tMin: (opts && opts.tMin) ?? -16,
      tMax: (opts && opts.tMax) ?? 40,
      maxTrips: (opts && opts.maxTrips) ?? 8,
      name: (opts && opts.name) || "未命名",
      brief: (opts && opts.brief) || "",
    };
  }

  function setCell(board, x, y, cell) {
    board.cells[y][x] = cell;
  }

  function defaultDeviceId(cell, x, y) {
    if (cell.id) return cell.id;
    if (cell.type === "ball" || cell.type === "launcher") return "L";
    if (cell.type === "target") return "G";
    if (cell.type === "drain") return "D";
    if (cell.type === "wall") return "A";
    return cell.type + "_" + x + "_" + y;
  }

  function indexBoard(board) {
    board.devices = [];
    board.controllers = board.controllers || [];
    for (let y = 0; y < board.h; y++) {
      for (let x = 0; x < board.w; x++) {
        const cell = board.cells[y][x];
        if (!cell || !CONTROLLABLE[cell.type]) continue;
        const id = defaultDeviceId(cell, x, y);
        cell.id = id;
        const device = {
          id,
          type: cell.type,
          x,
          y,
          inputs: (cell.inputs || []).slice(),
          invert: !!cell.invert,
        };
        board.devices.push(device);
        if (cell.type === "switch" || cell.type === "trigger") {
          let ctrl = controllerById(board, id);
          const n = cell.type === "trigger" ? Math.max(1, Math.round(Number(cell.n)) || 1) : cell.n || 1;
          if (!ctrl) {
            ctrl = {
              id,
              type: cell.type,
              x,
              y,
              n,
              initial: cell.initial || 0,
              inputs: device.inputs,
              invert: device.invert,
            };
            board.controllers.push(ctrl);
          } else {
            ctrl.x = x;
            ctrl.y = y;
            ctrl.n = n;
            ctrl.inputs = device.inputs;
            ctrl.invert = device.invert;
          }
        }
      }
    }
    return board;
  }

  function inputsAreLow(inputs, levelAt) {
    return !(inputs && inputs.length) || inputs.every((id) => levelAt(id) === 0);
  }

  function deviceIsActive(dev, levelAt) {
    if (!dev) return true;
    const low = inputsAreLow(dev.inputs, levelAt);
    return dev.invert ? !low : low;
  }

  function connect(board, fromId, toId) {
    const targetCell = (board.devices || []).find((d) => d.id === toId);
    const cell = targetCell ? board.cells[targetCell.y][targetCell.x] : null;
    if (cell) {
      cell.inputs = cell.inputs || [];
      if (!cell.inputs.includes(fromId)) cell.inputs.push(fromId);
    }
    indexBoard(board);
    return board;
  }

  root.Physics = {
    DIRS,
    CONTROLLABLE,
    key,
    inBounds,
    cellAt,
    timePortalAt,
    timePortalById,
    spacePortalAt,
    spacePortalById,
    deviceAt,
    deviceById,
    controllerById,
    timePortalDirs,
    timePortalShift,
    reflectMirror,
    circuitTick,
    doorAxis,
    doorCrossing,
    doorParallel,
    collide,
    cloneBoard,
    makeEmptyBoard,
    setCell,
    indexBoard,
    inputsAreLow,
    deviceIsActive,
    connect,
  };
})(typeof window !== "undefined" ? window : globalThis);

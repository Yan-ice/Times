/* Shared component icons.
 * Icons are drawn pointing east, then rotated by facing.
 * Mirrors stay a diagonal stroke and flip between slash and backslash.
 */
(function (root) {
  const ANGLES = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 };

  function stroke(ctx) {
    ctx.strokeStyle = "#dfead8";
    ctx.fillStyle = "#dfead8";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  function drawMirror(ctx, facing, size) {
    const s = size * 0.32;
    ctx.strokeStyle = "#d5e4f2";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (facing === "backslash") {
      ctx.moveTo(-s, -s);
      ctx.lineTo(s, s);
    } else {
      ctx.moveTo(-s, s);
      ctx.lineTo(s, -s);
    }
    ctx.stroke();
  }

  function drawBallMark(ctx, u) {
    ctx.beginPath();
    ctx.arc(0, 0, u * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(u * 0.95, 0);
    ctx.lineTo(u * 1.55, 0);
    ctx.stroke();
  }

  function drawTarget(ctx, u) {
    ctx.beginPath();
    ctx.arc(0, 0, u * 1.15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, u * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawDrain(ctx, u) {
    ctx.beginPath();
    ctx.arc(0, 0, u * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(u * 1.45, 0);
    ctx.lineTo(u * 0.25, -u * 0.48);
    ctx.moveTo(u * 1.45, 0);
    ctx.lineTo(u * 0.25, u * 0.48);
    ctx.stroke();
  }

  function drawWall(ctx, facing, size) {
    const s = size * 0.36;
    ctx.strokeStyle = "#d9cbb8";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (facing === "N" || facing === "S") {
      ctx.moveTo(-s, 0);
      ctx.lineTo(s, 0);
    } else {
      ctx.moveTo(0, -s);
      ctx.lineTo(0, s);
    }
    ctx.stroke();
  }

  function drawTime(ctx, u) {
    ctx.beginPath();
    ctx.arc(0, 0, u * 1.05, -1.05, 1.05);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-u * 0.15, 0);
    ctx.lineTo(u * 1.25, 0);
    ctx.moveTo(u * 1.25, 0);
    ctx.lineTo(u * 0.62, -u * 0.42);
    ctx.moveTo(u * 1.25, 0);
    ctx.lineTo(u * 0.62, u * 0.42);
    ctx.stroke();
  }

  function drawSpace(ctx, u) {
    ctx.beginPath();
    ctx.moveTo(u * 1.25, 0);
    ctx.lineTo(0, -u * 0.95);
    ctx.lineTo(-u * 1.25, 0);
    ctx.lineTo(0, u * 0.95);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-u * 0.15, 0);
    ctx.lineTo(u * 0.72, 0);
    ctx.stroke();
  }

  function drawSwitch(ctx, u) {
    ctx.beginPath();
    ctx.moveTo(-u * 0.95, u * 0.55);
    ctx.lineTo(u * 0.75, -u * 0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(u * 0.75, -u * 0.75, u * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTrigger(ctx, u) {
    ctx.beginPath();
    ctx.moveTo(-u * 1.25, u * 0.25);
    ctx.lineTo(-u * 0.25, u * 0.25);
    ctx.lineTo(u * 0.15, -u * 0.95);
    ctx.lineTo(u * 0.55, u * 0.25);
    ctx.lineTo(u * 1.3, u * 0.25);
    ctx.stroke();
  }

  function draw(ctx, type, facing, left, top, size) {
    ctx.save();
    ctx.translate(left + size / 2, top + size / 2);
    if (type === "mirror") {
      drawMirror(ctx, facing, size);
      ctx.restore();
      return;
    }
    if (type === "wall") {
      drawWall(ctx, facing, size);
      ctx.restore();
      return;
    }
    if (type === "target") {
      stroke(ctx);
      drawTarget(ctx, size * 0.22);
      ctx.restore();
      return;
    }
    ctx.rotate(ANGLES[facing] || 0);
    stroke(ctx);
    const u = size * 0.22;
    if (type === "ball" || type === "launcher") drawBallMark(ctx, u);
    else if (type === "drain") drawDrain(ctx, u);
    else if (type === "time") drawTime(ctx, u);
    else if (type === "space") drawSpace(ctx, u);
    else if (type === "switch") drawSwitch(ctx, u);
    else if (type === "trigger") drawTrigger(ctx, u);
    ctx.restore();
  }

  function cellColor(type) {
    if (type === "mirror") return "#8aa0b8";
    if (type === "target") return "#1f6b45";
    if (type === "drain") return "#3a2030";
    if (type === "wall") return "#4a4038";
    if (type === "ball" || type === "launcher") return "#3a2a14";
    if (type === "time") return "#163c44";
    if (type === "space") return "#1d2a44";
    if (type === "switch") return "#3a2a14";
    if (type === "trigger") return "#2a2140";
    return "#132013";
  }

  function drawCell(ctx, type, facing, left, top, size) {
    ctx.fillStyle = cellColor(type);
    ctx.fillRect(left + 1, top + 1, size - 2, size - 2);
    draw(ctx, type, facing, left, top, size);
  }

  root.Glyphs = { draw, drawCell, cellColor };
})(typeof window !== "undefined" ? window : globalThis);

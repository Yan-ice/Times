(function () {
  const Core = window.EditorCore;
  const canvas = document.getElementById("editorCanvas");
  const ctx = canvas.getContext("2d");
  const palette = document.getElementById("palette");
  const builtinSelect = document.getElementById("builtinSelect");
  const fileInput = document.getElementById("fileInput");
  const editorStatus = document.getElementById("editorStatus");
  const validateStatus = document.getElementById("validateStatus");
  const sceneForm = document.getElementById("sceneForm");
  const instanceForm = document.getElementById("instanceForm");
  const metaFields = document.getElementById("metaFields");
  const selectionHint = document.getElementById("selectionHint");
  const selectBtn = document.getElementById("selectBtn");
  const rotateBtn = document.getElementById("rotateBtn");
  const deleteBtn = document.getElementById("deleteBtn");
  const takeOffBtn = document.getElementById("takeOffBtn");
  const putBackBtn = document.getElementById("putBackBtn");

  const editorFile = document.getElementById("editorFile");
  const state = {
    scene: Core.emptyScene(),
    selectedId: null,
    tool: "select",
    drag: null,
    hover: null,
    fileName: "untitled.json",
    sourcePath: "",
    fileHandle: null,
  };

  function setStatus(text, kind) {
    editorStatus.textContent = text;
    editorStatus.className = "follow-status" + (kind ? " " + kind : "");
  }

  function selected() {
    return state.selectedId ? Core.instanceById(state.scene, state.selectedId) : null;
  }

  function cellMetrics() {
    const pad = 16;
    const cw = (canvas.width - pad * 2) / state.scene.w;
    const ch = (canvas.height - pad * 2) / state.scene.h;
    const size = Math.min(cw, ch);
    return {
      size,
      ox: (canvas.width - size * state.scene.w) / 2,
      oy: (canvas.height - size * state.scene.h) / 2,
    };
  }

  function cellFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
    const m = cellMetrics();
    const cx = Math.floor((x - m.ox) / m.size);
    const cy = Math.floor((y - m.oy) / m.size);
    if (cx < 0 || cy < 0 || cx >= state.scene.w || cy >= state.scene.h) return null;
    return { x: cx, y: cy };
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

  function draw() {
    const m = cellMetrics();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0c120c";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < state.scene.h; y++) {
      for (let x = 0; x < state.scene.w; x++) {
        ctx.fillStyle = "#132013";
        ctx.fillRect(m.ox + x * m.size + 1, m.oy + y * m.size + 1, m.size - 2, m.size - 2);
      }
    }

    state.scene.instances.forEach((inst) => {
      const x = m.ox + inst.x * m.size;
      const y = m.oy + inst.y * m.size;
      ctx.fillStyle = cellColor(inst.type);
      ctx.fillRect(x + 1, y + 1, m.size - 2, m.size - 2);
      Glyphs.draw(ctx, inst.type, inst.facing, x, y, m.size);
      if (inst.meta && inst.meta.invert) {
        ctx.fillStyle = "rgba(8,12,8,0.45)";
        ctx.fillRect(x + 1, y + 1, m.size - 2, m.size - 2);
        ctx.fillStyle = "#e2b15a";
        ctx.font = "11px sans-serif";
        ctx.fillText("反", x + 6, y + 14);
      }
      if (inst.type === "time") {
        ctx.fillStyle = inst.meta.dt < 0 ? "#6fd3d0" : "#e2b15a";
        ctx.font = "11px sans-serif";
        ctx.fillText((inst.meta.dt > 0 ? "+" : "") + inst.meta.dt, x + 6, y + m.size - 8);
      }
      if (Core.isRemoved(state.scene, inst.id)) {
        ctx.strokeStyle = "#e2b15a";
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 4, y + 4, m.size - 8, m.size - 8);
        ctx.setLineDash([]);
        ctx.fillStyle = "#e2b15a";
        ctx.font = "11px sans-serif";
        ctx.fillText("摘", x + m.size - 18, y + 14);
      }
      if (inst.id === state.selectedId) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 3, y + 3, m.size - 6, m.size - 6);
      }
    });

    state.scene.instances.forEach((inst) => {
      if (inst.type === "space" && inst.meta.pair) {
        const pair = Core.instanceById(state.scene, inst.meta.pair);
        if (!pair || pair.id < inst.id) return;
        ctx.strokeStyle = "#8fb4ff";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(m.ox + (inst.x + 0.5) * m.size, m.oy + (inst.y + 0.5) * m.size);
        ctx.lineTo(m.ox + (pair.x + 0.5) * m.size, m.oy + (pair.y + 0.5) * m.size);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      (inst.meta.targets || []).forEach((targetId) => {
        const target = Core.instanceById(state.scene, targetId);
        if (!target) return;
        ctx.strokeStyle = "rgba(226,177,90,0.7)";
        ctx.beginPath();
        ctx.moveTo(m.ox + (inst.x + 0.5) * m.size, m.oy + (inst.y + 0.5) * m.size);
        ctx.lineTo(m.ox + (target.x + 0.5) * m.size, m.oy + (target.y + 0.5) * m.size);
        ctx.stroke();
      });
    });

    if (state.drag && state.hover) {
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.strokeRect(m.ox + state.hover.x * m.size + 3, m.oy + state.hover.y * m.size + 3, m.size - 6, m.size - 6);
    }
  }

  function refreshInspector() {
    sceneForm.id.value = state.scene.id;
    sceneForm.name.value = state.scene.name;
    sceneForm.brief.value = state.scene.brief || "";
    sceneForm.w.value = state.scene.w;
    sceneForm.h.value = state.scene.h;
    sceneForm.tMin.value = state.scene.tMin;
    sceneForm.tMax.value = state.scene.tMax;
    sceneForm.maxTrips.value = state.scene.maxTrips;
    sceneForm.jinnDefault.value = state.scene.jinnDefault == null ? "" : String(state.scene.jinnDefault);

    const inst = selected();
    instanceForm.hidden = !inst;
    selectionHint.textContent = inst ? inst.id + " · " + inst.type : "当前没有选中组件。";
    if (!inst) {
      metaFields.innerHTML = "";
    } else {
      instanceForm.id.value = inst.id;
      instanceForm.type.value = inst.type;
      instanceForm.facing.value = inst.facing || "无";
      renderMetaFields(inst);
    }

    const check = Core.validate(state.scene);
    validateStatus.textContent = check.ok ? check.message : check.error;
    validateStatus.className = check.ok ? "status-ok" : "status-bad";
    takeOffBtn.disabled = !inst || inst.type === "ball" || inst.type === "launcher" || Core.isRemoved(state.scene, inst.id);
    putBackBtn.disabled = !inst || !Core.isRemoved(state.scene, inst.id);
    selectBtn.classList.toggle("active", state.tool === "select");
    [...palette.querySelectorAll("button")].forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.type === state.tool);
    });
    draw();
  }

  function renderMetaFields(inst) {
    metaFields.innerHTML = "";
    if (Physics.CONTROLLABLE[inst.type]) {
      const label = document.createElement("label");
      label.className = "meta-invert";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = !!inst.meta.invert;
      input.addEventListener("change", () => {
        Core.updateInstance(state.scene, inst.id, { meta: { invert: input.checked } });
        refreshInspector();
      });
      label.appendChild(input);
      label.appendChild(document.createTextNode("反转：默认失效，激活后才生效"));
      metaFields.appendChild(label);
    }
    if (inst.type === "time") {
      metaFields.appendChild(numberField("Δt", inst.meta.dt, (value) => {
        Core.updateInstance(state.scene, inst.id, { meta: { dt: value } });
        refreshInspector();
      }));
    }
    if (inst.type === "trigger") {
      metaFields.appendChild(numberField("n", inst.meta.n, (value) => {
        Core.updateInstance(state.scene, inst.id, { meta: { n: value } });
        refreshInspector();
      }));
    }
    if (inst.type === "space") {
      const label = document.createElement("label");
      label.textContent = "配对目标";
      const select = document.createElement("select");
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "未配对";
      select.appendChild(empty);
      state.scene.instances
        .filter((other) => other.type === "space" && other.id !== inst.id)
        .forEach((other) => {
          const option = document.createElement("option");
          option.value = other.id;
          option.textContent = other.id;
          if (inst.meta.pair === other.id) option.selected = true;
          select.appendChild(option);
        });
      select.addEventListener("change", () => {
        Core.updateInstance(state.scene, inst.id, { meta: { pair: select.value || null } });
        refreshInspector();
      });
      label.appendChild(select);
      metaFields.appendChild(label);
    }
    if (inst.type === "switch" || inst.type === "trigger") {
      const box = document.createElement("div");
      box.className = "meta-targets";
      const title = document.createElement("div");
      title.textContent = "配对目标";
      box.appendChild(title);
      state.scene.instances
        .filter((other) => other.id !== inst.id && other.type !== "ball" && other.type !== "launcher")
        .forEach((other) => {
          const label = document.createElement("label");
          const input = document.createElement("input");
          input.type = "checkbox";
          input.checked = (inst.meta.targets || []).includes(other.id);
          input.addEventListener("change", () => {
            const targets = new Set(inst.meta.targets || []);
            if (input.checked) targets.add(other.id);
            else targets.delete(other.id);
            Core.updateInstance(state.scene, inst.id, { meta: { targets: [...targets] } });
            refreshInspector();
          });
          label.appendChild(input);
          label.appendChild(document.createTextNode(other.id + " · " + other.type));
          box.appendChild(label);
        });
      metaFields.appendChild(box);
    }
  }

  function numberField(name, value, onChange) {
    const label = document.createElement("label");
    label.textContent = name;
    const input = document.createElement("input");
    input.type = "number";
    input.value = value;
    input.addEventListener("change", () => onChange(Number(input.value) || 0));
    label.appendChild(input);
    return label;
  }

  function currentFileLabel() {
    return state.sourcePath || state.fileName || "untitled.json";
  }

  function isProjectScenePath(path) {
    return /^(levels|scenes)\/[A-Za-z0-9._-]+\.json$/.test(String(path || ""));
  }

  function updateFileLabel() {
    if (editorFile) editorFile.textContent = currentFileLabel();
  }

  function loadScene(scene, fileName, message, extra) {
    extra = extra || {};
    state.scene = Core.normalizeScene(scene);
    state.selectedId = null;
    state.tool = "select";
    state.fileName = fileName || (state.scene.id || "untitled") + ".json";
    state.sourcePath = extra.sourcePath || "";
    state.fileHandle = extra.handle || null;
    updateFileLabel();
    setStatus(message || "已加载 " + state.scene.name);
    refreshInspector();
  }

  function downloadScene(text) {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = state.fileName || (state.scene.id || "untitled") + ".json";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function writeToHandle(handle, text) {
    const bytes = new TextEncoder().encode(text);
    const writable = await handle.createWritable({ keepExistingData: true });
    try {
      await writable.write({ type: "write", position: 0, data: bytes });
      await writable.truncate(bytes.length);
    } finally {
      await writable.close();
    }
  }

  async function putProjectFile(path, text) {
    if (!isProjectScenePath(path)) return false;
    const res = await fetch(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: text,
    });
    return res.ok;
  }

  async function pickSaveHandle(suggestedName) {
    return window.showSaveFilePicker({
      suggestedName: suggestedName || "untitled.json",
      types: [{ description: "场景配置", accept: { "application/json": [".json"] } }],
    });
  }

  async function saveScene(saveAs) {
    const text = Core.serialize(state.scene);
    if (!String(text || "").trim()) throw new Error("拒绝保存空配置");
    const label = currentFileLabel();
    if (!saveAs && state.fileHandle) {
      await writeToHandle(state.fileHandle, text);
      setStatus("已写回 " + label, "status-ok");
      return;
    }
    if (!saveAs && state.sourcePath && (await putProjectFile(state.sourcePath, text))) {
      setStatus("已写回 " + state.sourcePath, "status-ok");
      return;
    }
    if (window.showSaveFilePicker) {
      try {
        const handle = await pickSaveHandle(state.fileName);
        await writeToHandle(handle, text);
        state.fileHandle = handle;
        state.fileName = handle.name;
        if (!isProjectScenePath(state.sourcePath)) state.sourcePath = handle.name;
        updateFileLabel();
        setStatus("已保存 " + handle.name, "status-ok");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
        throw err;
      }
    }
    downloadScene(text);
    setStatus("已导出 " + label + "。本地写回请用 python serve.py 启动，或用「打开文件」选中后再保存。", "status-ok");
  }

  async function openLocalFile() {
    if (window.showOpenFilePicker) {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: "场景配置", accept: { "application/json": [".json"] } }],
      });
      const file = await handle.getFile();
      const text = await file.text();
      loadScene(Core.parseScene(text), handle.name, "已打开 " + handle.name, {
        handle,
        sourcePath: handle.name,
      });
      return;
    }
    fileInput.click();
  }

  function renderPalette() {
    palette.innerHTML = "";
    Object.keys(Components.TEMPLATES).forEach((type) => {
      const template = Components.TEMPLATES[type];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.type = type;
      btn.textContent = template.name;
      btn.addEventListener("click", () => {
        state.tool = type;
        refreshInspector();
      });
      palette.appendChild(btn);
    });
  }

  canvas.addEventListener("pointerdown", (ev) => {
    const cell = cellFromEvent(ev);
    if (!cell) return;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch (err) {
      /* Synthetic pointer events may not support capture. */
    }
    const hit = Core.instanceAt(state.scene, cell.x, cell.y);
    if (state.tool !== "select") {
      try {
        const inst = Core.place(state.scene, state.tool, cell.x, cell.y);
        state.selectedId = inst.id;
        setStatus("已摆放 " + inst.id);
      } catch (err) {
        setStatus(err.message, "status-bad");
      }
      refreshInspector();
      return;
    }
    if (hit) {
      state.selectedId = hit.id;
      state.drag = { id: hit.id, fromX: hit.x, fromY: hit.y };
      canvas.classList.add("dragging");
    } else {
      state.selectedId = null;
    }
    refreshInspector();
  });

  canvas.addEventListener("pointermove", (ev) => {
    state.hover = cellFromEvent(ev);
    if (state.drag) draw();
  });

  canvas.addEventListener("pointerup", (ev) => {
    const cell = cellFromEvent(ev);
    if (state.drag && cell) {
      try {
        Core.move(state.scene, state.drag.id, cell.x, cell.y);
        if (cell.x !== state.drag.fromX || cell.y !== state.drag.fromY) {
          setStatus("已移动 " + state.drag.id + " 到 (" + cell.x + ", " + cell.y + ")");
        }
      } catch (err) {
        setStatus(err.message, "status-bad");
      }
    }
    state.drag = null;
    canvas.classList.remove("dragging");
    refreshInspector();
  });

  sceneForm.addEventListener("change", () => {
    Core.updateScene(state.scene, {
      id: sceneForm.id.value.trim() || "untitled",
      name: sceneForm.name.value,
      brief: sceneForm.brief.value,
      w: sceneForm.w.value,
      h: sceneForm.h.value,
      tMin: sceneForm.tMin.value,
      tMax: sceneForm.tMax.value,
      maxTrips: sceneForm.maxTrips.value,
      jinnDefault: sceneForm.jinnDefault.value === "" ? "" : sceneForm.jinnDefault.value === "true",
    });
    refreshInspector();
  });

  instanceForm.addEventListener("change", () => {
    const inst = selected();
    if (!inst) return;
    try {
      const next = Core.updateInstance(state.scene, inst.id, { id: instanceForm.id.value.trim() });
      state.selectedId = next.id;
      setStatus("已更新 " + next.id);
    } catch (err) {
      setStatus(err.message, "status-bad");
    }
    refreshInspector();
  });

  document.getElementById("newBtn").addEventListener("click", () => {
    loadScene(Core.emptyScene(), "untitled.json", "已新建空白场景");
  });
  document.getElementById("loadBuiltinBtn").addEventListener("click", () => {
    const file = builtinSelect.value;
    if (!file) return;
    fetch(file, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("无法加载 " + file);
        return res.json();
      })
      .then((scene) =>
        loadScene(scene, file.split("/").pop(), "已加载 " + file, { sourcePath: file })
      )
      .catch((err) => setStatus(err.message, "status-bad"));
  });
  document.getElementById("openBtn").addEventListener("click", () => {
    openLocalFile().catch((err) => {
      if (err && err.name === "AbortError") return;
      setStatus(err.message, "status-bad");
    });
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    file.text().then((text) =>
      loadScene(Core.parseScene(text), file.name, "已打开 " + file.name, { sourcePath: file.name })
    );
    fileInput.value = "";
  });
  document.getElementById("saveBtn").addEventListener("click", () => {
    saveScene().catch((err) => setStatus(err.message, "status-bad"));
  });
  const saveAsBtn = document.getElementById("saveAsBtn");
  if (saveAsBtn) {
    saveAsBtn.addEventListener("click", () => {
      saveScene(true).catch((err) => setStatus(err.message, "status-bad"));
    });
  }
  document.getElementById("previewBtn").addEventListener("click", () => {
    const check = Core.validate(state.scene);
    if (!check.ok) {
      setStatus("还不能预览：" + check.error, "status-bad");
      return;
    }
    sessionStorage.setItem("chronoportals.previewScene", Core.serialize(state.scene));
    window.open("solver.html?preview=1", "_blank");
  });
  selectBtn.addEventListener("click", () => {
    state.tool = "select";
    refreshInspector();
  });
  rotateBtn.addEventListener("click", () => {
    const inst = selected();
    if (!inst) {
      setStatus("先选中一个组件再旋转。", "status-bad");
      return;
    }
    Core.rotate(state.scene, inst.id);
    setStatus("已旋转 " + inst.id + " 到 " + (inst.facing || "原朝向"));
    refreshInspector();
  });
  deleteBtn.addEventListener("click", () => {
    const inst = selected();
    if (!inst) return;
    Core.remove(state.scene, inst.id);
    state.selectedId = null;
    setStatus("已删除 " + inst.id);
    refreshInspector();
  });
  takeOffBtn.addEventListener("click", () => {
    const inst = selected();
    if (!inst) return;
    try {
      Core.takeOff(state.scene, inst.id);
      setStatus("已摘下 " + inst.id + "。有效场景加上摘下记录后，就可以当关卡。");
    } catch (err) {
      setStatus(err.message, "status-bad");
    }
    refreshInspector();
  });
  putBackBtn.addEventListener("click", () => {
    const inst = selected();
    if (!inst) return;
    try {
      Core.putBack(state.scene, inst.id);
      setStatus("已放回 " + inst.id);
    } catch (err) {
      setStatus(err.message, "status-bad");
    }
    refreshInspector();
  });

  window.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === "s") {
      ev.preventDefault();
      saveScene(ev.shiftKey).catch((err) => setStatus(err.message, "status-bad"));
      return;
    }
    if (ev.target && /input|textarea|select/i.test(ev.target.tagName)) return;
    if (ev.key === "r" || ev.key === "R") rotateBtn.click();
    if (ev.key === "Delete" || ev.key === "Backspace") deleteBtn.click();
    if (ev.key === "Escape") {
      state.tool = "select";
      refreshInspector();
    }
  });

  renderPalette();
  Promise.all([
    fetch("levels/campaign.json", { cache: "no-store" }).then((res) => (res.ok ? res.json() : { chapters: [] })),
    fetch("scenes/manifest.json", { cache: "no-store" }).then((res) => {
      if (!res.ok) throw new Error("无法读取场景清单");
      return res.json();
    }),
  ])
    .then(([campaign, manifest]) => {
      builtinSelect.innerHTML = "";
      const levelGroup = document.createElement("optgroup");
      levelGroup.label = "闯关";
      ((campaign && campaign.chapters) || []).forEach((chapter) => {
        (chapter.levels || []).forEach((entry) => {
          const id = typeof entry === "string" ? entry : entry.id;
          const option = document.createElement("option");
          option.value = "levels/" + id + ".json";
          option.textContent = id + ".json";
          levelGroup.appendChild(option);
        });
      });
      if (levelGroup.childNodes.length) builtinSelect.appendChild(levelGroup);
      const sceneGroup = document.createElement("optgroup");
      sceneGroup.label = "演示场景";
      (manifest.scenes || []).forEach((file) => {
        const option = document.createElement("option");
        option.value = "scenes/" + file;
        option.textContent = file;
        sceneGroup.appendChild(option);
      });
      builtinSelect.appendChild(sceneGroup);
    })
    .catch(() => {
      builtinSelect.innerHTML = "<option value=''>无法读取清单</option>";
    });
  loadScene(Core.emptyScene(), "untitled.json", "已打开空白场景。也可以加载内置场景或本地文件。");
})();

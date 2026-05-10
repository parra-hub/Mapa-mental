// MindForge — versão estática (HTML + CSS + JS puros)
(() => {
  const STORAGE_KEY = "mindforge:v1";
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- State ----------
  let nodes = loadInitial();
  let view = { x: 0, y: 0, scale: 1 };
  let editingId = null;
  let editText = "";
  let menu = null; // { x, y, nodeId }
  let lightbox = null; // { kind:"image"|"pdf", src, name }

  let pendingImageId = null;
  let pendingPdfId = null;

  // Pan
  const panState = { active: false, sx: 0, sy: 0, ox: 0, oy: 0 };
  // Drag
  const dragState = { id: null, sx: 0, sy: 0, ox: 0, oy: 0, moved: false };
  // Touch
  const touchState = { mode: null, id: null, sx: 0, sy: 0, ox: 0, oy: 0 };

  // ---------- DOM refs ----------
  const $canvas = document.getElementById("canvas");
  const $world = document.getElementById("world");
  const $linesGroup = document.getElementById("lines-group");
  const $nodesLayer = document.getElementById("nodes-layer");
  const $imgInput = document.getElementById("img-input");
  const $pdfInput = document.getElementById("pdf-input");
  const $ctxOverlay = document.getElementById("ctx-overlay");
  const $ctxMenu = document.getElementById("ctx-menu");
  const $lightbox = document.getElementById("lightbox");
  const $lightboxContent = document.getElementById("lightbox-content");
  const $lightboxClose = document.getElementById("lightbox-close");

  // ---------- Persistence ----------
  function loadInitial() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    const rootId = uid();
    return [
      { id: rootId, text: "Meu Mapa Mental", x: 600, y: 320, parentId: null, expanded: true },
      { id: uid(), text: "Ideias",     x: 300, y: 180, parentId: rootId, expanded: true },
      { id: uid(), text: "Projetos",   x: 920, y: 180, parentId: rootId, expanded: true },
      { id: uid(), text: "Tarefas",    x: 300, y: 480, parentId: rootId, expanded: true },
      { id: uid(), text: "Inspiração", x: 920, y: 480, parentId: rootId, expanded: true },
    ];
  }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(nodes)); } catch (e) {}
  }

  // ---------- Helpers ----------
  function byId(id) { return nodes.find((n) => n.id === id); }
  function childrenOf(id) { return nodes.filter((n) => n.parentId === id); }
  function updateNode(id, patch) {
    const n = byId(id);
    if (!n) return;
    Object.assign(n, patch);
    persist();
    render();
  }
  function collectDescendants(id) {
    const out = [];
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop();
      for (const k of childrenOf(cur)) { out.push(k.id); stack.push(k.id); }
    }
    return out;
  }
  function deleteNode(id) {
    const toRemove = new Set([id, ...collectDescendants(id)]);
    nodes = nodes.filter((n) => !toRemove.has(n.id));
    persist();
    render();
  }
  function isVisible(n) {
    let cur = n;
    while (cur && cur.parentId) {
      const p = byId(cur.parentId);
      if (!p) return false;
      if (!p.expanded) return false;
      cur = p;
    }
    return true;
  }
  function visibleNodes() { return nodes.filter(isVisible); }

  function addChild(parentId) {
    const id = uid();
    let x = 200, y = 200;
    if (parentId) {
      const p = byId(parentId);
      if (p) {
        const sibs = childrenOf(parentId);
        const angle = (sibs.length * 50 + 30) * (Math.PI / 180);
        x = p.x + Math.cos(angle) * 220;
        y = p.y + Math.sin(angle) * 180;
        if (!p.expanded) p.expanded = true;
      }
    } else {
      const rect = $canvas.getBoundingClientRect();
      x = (rect.width / 2 - view.x) / view.scale;
      y = (rect.height / 2 - view.y) / view.scale;
    }
    const newNode = {
      id, text: parentId ? "Novo subtópico" : "Novo tópico",
      parentId, x, y, expanded: true,
    };
    nodes.push(newNode);
    persist();
    render();
    setTimeout(() => { startEdit(newNode); }, 50);
  }

  function startEdit(n) {
    editingId = n.id;
    editText = n.text;
    render();
    const input = document.querySelector(`[data-node-id="${n.id}"] input.edit-input`);
    if (input) { input.focus(); input.select(); }
  }
  function commitEdit() {
    if (editingId) updateNode(editingId, { text: editText.trim() });
    editingId = null;
    render();
  }
  function cancelEdit() { editingId = null; render(); }

  // ---------- Files ----------
  function triggerImage(id) { pendingImageId = id; $imgInput.click(); }
  function triggerPdf(id)   { pendingPdfId   = id; $pdfInput.click(); }

  $imgInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    const id = pendingImageId;
    e.target.value = "";
    if (!file || !id) return;
    const reader = new FileReader();
    reader.onload = () => updateNode(id, { image: reader.result });
    reader.readAsDataURL(file);
  });
  $pdfInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    const id = pendingPdfId;
    e.target.value = "";
    if (!file || !id) return;
    if (file.size > 8 * 1024 * 1024) {
      alert("PDF muito grande (limite ~8MB para salvar no navegador).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => updateNode(id, { pdf: reader.result, pdfName: file.name });
    reader.readAsDataURL(file);
  });

  // ---------- Lightbox ----------
  function openLightbox(lb) {
    lightbox = lb;
    $lightboxContent.innerHTML = "";
    if (lb.kind === "image") {
      const img = document.createElement("img");
      img.src = lb.src; img.alt = "";
      img.addEventListener("click", (e) => e.stopPropagation());
      $lightboxContent.appendChild(img);
    } else {
      const f = document.createElement("iframe");
      f.src = lb.src; f.title = lb.name || "PDF";
      f.addEventListener("click", (e) => e.stopPropagation());
      $lightboxContent.appendChild(f);
    }
    $lightbox.classList.remove("hidden");
  }
  function closeLightbox() { lightbox = null; $lightbox.classList.add("hidden"); $lightboxContent.innerHTML = ""; }
  $lightbox.addEventListener("click", closeLightbox);
  $lightbox.addEventListener("contextmenu", (e) => { e.preventDefault(); closeLightbox(); });
  $lightboxClose.addEventListener("click", (e) => { e.stopPropagation(); closeLightbox(); });

  // ---------- Context menu ----------
  function openMenu(x, y, nodeId) {
    menu = { x, y, nodeId };
    const node = byId(nodeId);
    if (!node) return;

    const items = [];
    items.push({ icon: "＋", label: "Adicionar subtópico", action: () => addChild(node.id) });
    items.push({ icon: "✎", label: "Editar texto", action: () => startEdit(node) });
    items.push({ icon: "🖼", label: node.image ? "Trocar imagem" : "Inserir imagem", action: () => triggerImage(node.id) });
    if (node.image) {
      items.push({ icon: "⤢", label: "Expandir imagem", action: () => openLightbox({ kind: "image", src: node.image }) });
      items.push({ icon: "✕", label: "Remover imagem", action: () => updateNode(node.id, { image: undefined }) });
    }
    items.push({ icon: "📄", label: node.pdf ? "Trocar PDF" : "Inserir PDF", action: () => triggerPdf(node.id) });
    if (node.pdf) {
      items.push({ icon: "⤢", label: "Expandir PDF", action: () => openLightbox({ kind: "pdf", src: node.pdf, name: node.pdfName }) });
      items.push({ icon: "✕", label: "Remover PDF", action: () => updateNode(node.id, { pdf: undefined, pdfName: undefined }) });
    }
    items.push({ icon: "🗑", label: "Excluir tópico", action: () => deleteNode(node.id), danger: true });

    $ctxMenu.innerHTML = "";
    for (const it of items) {
      const b = document.createElement("button");
      b.className = "item" + (it.danger ? " danger" : "");
      b.innerHTML = `<span class="ic">${it.icon}</span><span>${escapeHtml(it.label)}</span>`;
      b.addEventListener("click", () => { it.action(); closeMenu(); });
      $ctxMenu.appendChild(b);
    }
    const left = Math.min(x, window.innerWidth - 220);
    const top = Math.min(y, window.innerHeight - 320);
    $ctxMenu.style.left = left + "px";
    $ctxMenu.style.top = top + "px";
    $ctxMenu.classList.remove("hidden");
    $ctxOverlay.classList.remove("hidden");
  }
  function closeMenu() {
    menu = null;
    $ctxMenu.classList.add("hidden");
    $ctxOverlay.classList.add("hidden");
  }
  $ctxOverlay.addEventListener("click", closeMenu);
  $ctxOverlay.addEventListener("contextmenu", (e) => { e.preventDefault(); closeMenu(); });

  // ---------- Pan / Zoom ----------
  $canvas.addEventListener("mousedown", (e) => {
    if (e.target.closest("[data-node-id]")) return;
    panState.active = true;
    panState.sx = e.clientX; panState.sy = e.clientY;
    panState.ox = view.x; panState.oy = view.y;
  });
  window.addEventListener("mousemove", (e) => {
    if (panState.active) {
      view.x = panState.ox + (e.clientX - panState.sx);
      view.y = panState.oy + (e.clientY - panState.sy);
      applyView();
    }
    if (dragState.id) {
      const dx = (e.clientX - dragState.sx) / view.scale;
      const dy = (e.clientY - dragState.sy) / view.scale;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragState.moved = true;
      const n = byId(dragState.id);
      if (n) { n.x = dragState.ox + dx; n.y = dragState.oy + dy; positionNode(n); updateLines(); }
    }
  });
  window.addEventListener("mouseup", () => {
    panState.active = false;
    if (dragState.id) { persist(); }
    dragState.id = null;
  });
  $canvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = -e.deltaY * 0.0015;
    view.scale = Math.min(2, Math.max(0.4, view.scale + delta));
    applyView();
  }, { passive: false });

  // Touch (basic)
  $canvas.addEventListener("touchstart", (e) => {
    if (e.target.closest("[data-node-id]")) return;
    const t = e.touches[0];
    touchState.mode = "pan"; touchState.sx = t.clientX; touchState.sy = t.clientY;
    touchState.ox = view.x; touchState.oy = view.y;
  });
  $canvas.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (touchState.mode === "pan") {
      view.x = touchState.ox + (t.clientX - touchState.sx);
      view.y = touchState.oy + (t.clientY - touchState.sy);
      applyView();
    } else if (touchState.mode === "node" && touchState.id) {
      const n = byId(touchState.id);
      if (n) {
        n.x = touchState.ox + (t.clientX - touchState.sx) / view.scale;
        n.y = touchState.oy + (t.clientY - touchState.sy) / view.scale;
        positionNode(n); updateLines();
      }
    }
  });
  $canvas.addEventListener("touchend", () => {
    if (touchState.mode === "node") persist();
    touchState.mode = null; touchState.id = null;
  });

  function applyView() {
    $world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  }

  // ---------- Toolbar ----------
  document.getElementById("btn-add").addEventListener("click", () => addChild(null));
  document.getElementById("btn-clear").addEventListener("click", () => {
    if (!confirm("Apagar todo o mapa mental?")) return;
    const rootId = uid();
    nodes = [{ id: rootId, text: "Meu Mapa Mental", x: 600, y: 320, parentId: null, expanded: true }];
    persist(); render();
  });
  document.getElementById("btn-center").addEventListener("click", () => {
    const rect = $canvas.getBoundingClientRect();
    const target = nodes.find((n) => n.parentId === null) || nodes[0];
    if (!target) { view = { x: 0, y: 0, scale: 1 }; applyView(); return; }
    view = { scale: 1, x: rect.width / 2 - target.x, y: rect.height / 2 - target.y };
    applyView();
  });

  // ---------- Render ----------
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c]));
  }

  function positionNode(n) {
    const el = $nodesLayer.querySelector(`[data-node-id="${n.id}"]`);
    if (el) { el.style.left = n.x + "px"; el.style.top = n.y + "px"; }
  }

  function updateLines() {
    const visible = new Set(visibleNodes().map((n) => n.id));
    $linesGroup.innerHTML = "";
    for (const n of nodes) {
      if (!n.parentId || !visible.has(n.id)) continue;
      const p = byId(n.parentId);
      if (!p) continue;
      const x1 = p.x + 5000, y1 = p.y + 5000, x2 = n.x + 5000, y2 = n.y + 5000;
      const mx = (x1 + x2) / 2;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`);
      path.setAttribute("stroke", "url(#line-grad)");
      path.setAttribute("stroke-width", "2");
      path.setAttribute("fill", "none");
      path.setAttribute("filter", "url(#line-glow)");
      path.setAttribute("class", "line-anim");
      $linesGroup.appendChild(path);
    }
  }

  function render() {
    applyView();
    $nodesLayer.innerHTML = "";
    const visible = visibleNodes();
    for (const n of visible) {
      const isMain = n.parentId === null;
      const el = document.createElement("div");
      el.className = "node " + (isMain ? "main" : "sub");
      el.dataset.nodeId = n.id;
      el.style.left = n.x + "px";
      el.style.top = n.y + "px";

      // stagger animation delay for sub nodes
      if (!isMain) {
        const sibs = childrenOf(n.parentId);
        const idx = sibs.findIndex((s) => s.id === n.id);
        el.style.animationDelay = (Math.max(0, idx) * 60) + "ms";
      }

      // image
      if (n.image) {
        const img = document.createElement("img");
        img.className = "thumb";
        img.src = n.image; img.alt = "";
        el.appendChild(img);
      }
      // pdf
      if (n.pdf) {
        const btn = document.createElement("button");
        btn.className = "pdf-btn";
        btn.title = "Abrir PDF";
        btn.innerHTML = `<span class="ic">📄</span><span class="name">${escapeHtml(n.pdfName || "Documento.pdf")}</span><span>⤢</span>`;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          openLightbox({ kind: "pdf", src: n.pdf, name: n.pdfName });
        });
        el.appendChild(btn);
      }

      // text / edit
      if (editingId === n.id) {
        const row = document.createElement("div");
        row.className = "edit-row";
        row.addEventListener("click", (e) => e.stopPropagation());
        row.addEventListener("mousedown", (e) => e.stopPropagation());
        const input = document.createElement("input");
        input.className = "edit-input";
        input.value = editText;
        input.addEventListener("input", (e) => { editText = e.target.value; });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") commitEdit();
          else if (e.key === "Escape") cancelEdit();
        });
        const ok = document.createElement("button");
        ok.className = "btn-icon"; ok.textContent = "✓";
        ok.addEventListener("click", commitEdit);
        const cancel = document.createElement("button");
        cancel.className = "btn-icon"; cancel.textContent = "✕";
        cancel.addEventListener("click", cancelEdit);
        row.appendChild(input); row.appendChild(ok); row.appendChild(cancel);
        el.appendChild(row);
      } else if (n.text) {
        const t = document.createElement("div");
        t.className = "text";
        t.textContent = n.text;
        el.appendChild(t);
      }

      // child counter badge
      const kids = childrenOf(n.id);
      if (kids.length > 0) {
        const badge = document.createElement("div");
        badge.className = "badge";
        badge.textContent = (n.expanded ? "−" : "+") + " " + kids.length;
        el.appendChild(badge);
      }

      // events
      el.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        if (e.target.closest(".edit-row")) return;
        e.stopPropagation();
        closeMenu();
        dragState.id = n.id;
        dragState.sx = e.clientX; dragState.sy = e.clientY;
        dragState.ox = n.x; dragState.oy = n.y;
        dragState.moved = false;
      });
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault(); e.stopPropagation();
        openMenu(e.clientX, e.clientY, n.id);
      });
      el.addEventListener("touchstart", (e) => {
        const t = e.touches[0];
        touchState.mode = "node"; touchState.id = n.id;
        touchState.sx = t.clientX; touchState.sy = t.clientY;
        touchState.ox = n.x; touchState.oy = n.y;
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (dragState.moved) { dragState.moved = false; return; }
        if (editingId === n.id) return;
        if (e.target.closest(".pdf-btn") || e.target.closest(".edit-row")) return;
        const hasKids = childrenOf(n.id).length > 0;
        if (hasKids) updateNode(n.id, { expanded: !n.expanded });
      });

      $nodesLayer.appendChild(el);
    }
    updateLines();
  }

  // ---------- Init ----------
  render();
})();

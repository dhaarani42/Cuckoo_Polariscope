(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = 1280;
  const H = 720;
  const TAU = Math.PI * 2;
  const COLORS = {
    ink: "#100e20", panel: "#19172a", panel2: "#211e32", gold: "#e8c27b",
    pale: "#f6efe0", muted: "#aaa6b5", dim: "#736e82", teal: "#60dbc9",
    purple: "#a891fa", red: "#fa716e", orange: "#efa96a"
  };
  const screens = new Set(["title", "instructions", "playing", "paused", "levelClear", "victory", "defeat"]);
  const keysDown = new Set();
  let screen = "title";
  let priorScreen = "playing";
  let currentLevel = 0;
  let game = null;
  let buttons = [];
  let lastTime = 0;
  let elapsed = 0;
  let audioContext = null;
  let muted = false;
  let pixelRatio = 1;
  let pointer = { x: -1, y: -1 };
  let message = "";
  let messageTime = 0;
  let transition = 1;

  const levelSpecs = [
    {
      name: "THE CLOCKMAKER'S LESSON",
      subtitle: "One bridge. Two filters. Find the hidden line.",
      intro: "The old bridge is sound beneath the shimmer. Turn each filter until its needle meets the gold mark, then confirm it. Let the mechanism breathe between adjustments.",
      pressureLimit: 100, pressureFall: 10, turnCost: 8, travelCost: 0,
      targets: [45, 135], starts: [0, 180],
      bridges: [{ a: 0, b: 1, hue: 184, label: "LESSON BRIDGE" }],
      positions: [{ x: 394, y: 409 }, { x: 884, y: 409 }],
      routes: [[0, 1]], weights: []
    },
    {
      name: "THE CUCKOO CHAMBER",
      subtitle: "Three bridges. A restless clock. Keep your timing.",
      intro: "Three bridges share the chamber with a pair of wandering weights. Click a neighboring station to travel; a weight may close that walkway for a moment. Align both ends of each bridge, and watch the pressure.",
      pressureLimit: 92, pressureFall: 6, turnCost: 11, travelCost: 2,
      targets: [30, 150, 75, 255, 120, 300],
      starts: [330, 180, 120, 285, 60, 210],
      bridges: [
        { a: 0, b: 1, hue: 186, label: "NORTH BRIDGE" },
        { a: 2, b: 3, hue: 277, label: "VIOLET BRIDGE" },
        { a: 4, b: 5, hue: 43, label: "FINAL BRIDGE" }
      ],
      positions: [
        { x: 215, y: 412 }, { x: 402, y: 412 },
        { x: 585, y: 412 }, { x: 772, y: 412 },
        { x: 958, y: 412 }, { x: 1145, y: 412 }
      ],
      routes: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]],
      weights: [
        { route: 1, phase: 0.1, speed: 0.78, duty: 0.45 },
        { route: 3, phase: 2.1, speed: 0.64, duty: 0.43 }
      ]
    }
  ];

  function makeGame(levelIndex) {
    const spec = levelSpecs[levelIndex];
    return {
      spec,
      pressure: 0,
      nodes: spec.targets.map((target, i) => ({
        angle: spec.starts[i] % 360, target, confirmed: false
      })),
      bridges: spec.bridges.map(() => ({ stable: false, pulse: 0, integrity: 100 })),
      selected: 0,
      avatar: 0,
      score: 0,
      time: 0,
      rotations: 0,
      lastAction: 0,
      failureReason: ""
    };
  }

  function drawSpanStatus(x, y) {
    const bridgeIndex = bridgeForNode(game.selected);
    const bridge = game.spec.bridges[bridgeIndex];
    const state = game.bridges[bridgeIndex];
    panel(x, y, 300, 77, 12, "rgba(24,22,39,.88)", "rgba(232,194,123,.16)");
    text("ACTIVE SPAN", x + 15, y + 17, 8, "#9e99a8", { weight: 800, letterSpacing: 1.6 });
    text(bridge.label, x + 15, y + 36, 9, "#d4cbd7", { weight: 700, family: "DM Mono, monospace" });
    text(state.stable ? "STABILISED" : `${state.integrity}%`, x + 285, y + 36, 9,
      state.stable ? COLORS.teal : state.integrity <= 50 ? COLORS.red : COLORS.gold,
      { align: "right", weight: 700, family: "DM Mono, monospace" });
    pathRoundRect(x + 15, y + 52, 270, 7, 4);
    ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fill();
    const fillWidth = 270 * (state.stable ? 1 : state.integrity / 100);
    if (fillWidth > 0) {
      pathRoundRect(x + 15, y + 52, fillWidth, 7, 4);
      ctx.fillStyle = state.stable ? COLORS.teal : state.integrity <= 50 ? COLORS.red : COLORS.gold;
      ctx.fill();
    }
  }

  function startLevel(index) {
    currentLevel = index;
    game = makeGame(index);
    screen = "playing";
    message = index === 0 ? "Start at either filter. The gold tick is your target." : "A weight is crossing the lower walkways. Time your route.";
    messageTime = 4;
    transition = 0;
    playTone(440, 0.08, "sine");
    canvas.focus();
  }

  function goToTitle() {
    screen = "title";
    game = null;
    transition = 0;
  }

  function setMessage(text, duration = 2.2) {
    message = text;
    messageTime = duration;
  }

  function ensureAudio() {
    if (muted) return null;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioContext) audioContext = new AudioCtor();
    if (audioContext.state === "suspended") audioContext.resume();
    return audioContext;
  }

  function playTone(frequency, duration = 0.09, type = "sine", volume = 0.045) {
    const audio = ensureAudio();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, audio.currentTime);
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + duration);
  }

  function toggleMute() {
    muted = !muted;
    if (!muted) playTone(540, 0.08);
    setMessage(muted ? "Sound muted." : "Sound on.", 1.4);
  }

  function normalizedAngle(degrees) {
    return ((degrees % 360) + 360) % 360;
  }

  function angleDifference(a, b) {
    const diff = Math.abs(normalizedAngle(a) - normalizedAngle(b));
    return Math.min(diff, 360 - diff);
  }

  function isAligned(node) {
    return angleDifference(node.angle, node.target) <= 1;
  }

  function bridgeForNode(nodeIndex) {
    return game.spec.bridges.findIndex(bridge => bridge.a === nodeIndex || bridge.b === nodeIndex);
  }

  function canRoute(from, to) {
    if (from === to) return true;
    const routeIndex = game.spec.routes.findIndex(([a, b]) =>
      (a === from && b === to) || (a === to && b === from));
    if (routeIndex < 0) return false;
    return !game.spec.weights.some(weight => {
      if (weight.route !== routeIndex) return false;
      const cycle = (game.time * weight.speed + weight.phase) % 1;
      return Math.abs(cycle - 0.5) < weight.duty / 2;
    });
  }

  function moveToNode(index) {
    if (!game || index < 0 || index >= game.nodes.length) return;
    if (index === game.selected) return;
    const selected = game.selected;
    if (Math.abs(index - selected) !== 1 || !canRoute(selected, index)) {
      setMessage(Math.abs(index - selected) !== 1 ? "Follow the connected walkway to a neighboring station." : "The cuckoo weight blocks that walkway. Wait for it to pass.", 2.5);
      playTone(150, 0.12, "triangle", 0.028);
      return;
    }
    game.selected = index;
    game.avatar = index;
    game.pressure = Math.min(game.spec.pressureLimit, game.pressure + game.spec.travelCost);
    game.lastAction = game.time;
    playTone(320 + index * 36, 0.06, "triangle", 0.035);
  }

  function rotateSelected(direction) {
    if (screen !== "playing" || !game) return;
    const node = game.nodes[game.selected];
    if (!node || node.confirmed) {
      setMessage("This filter is locked in place.", 1.5);
      return;
    }
    node.angle = normalizedAngle(node.angle + direction * 15);
    game.pressure = Math.min(game.spec.pressureLimit, game.pressure + game.spec.turnCost);
    game.rotations += 1;
    game.lastAction = game.time;
    playTone(direction > 0 ? 520 : 390, 0.055, "sine", 0.04);
    if (isAligned(node)) setMessage("Needle aligned. Press SPACE to lock this filter.", 1.8);
  }

  function confirmAlignment() {
    if (screen !== "playing" || !game) return;
    const nodeIndex = game.selected;
    const node = game.nodes[nodeIndex];
    const bridgeIndex = bridgeForNode(nodeIndex);
    const bridge = game.spec.bridges[bridgeIndex];
    const bridgeState = game.bridges[bridgeIndex];
    if (node.confirmed) {
      setMessage("This filter is already locked.", 1.4);
      return;
    }
    if (!isAligned(node)) {
      bridgeState.integrity = Math.max(0, bridgeState.integrity - 25);
      if (bridgeState.integrity === 0) {
        game.failureReason = "bridge";
        screen = "defeat";
        transition = 0;
        setMessage("The repeated strain fractures the glass span.", 3);
        playTone(105, 0.55, "sawtooth", 0.06);
        return;
      }
      setMessage(`Misaligned. The span strains — ${bridgeState.integrity}% integrity remains.`, 2.4);
      playTone(185, 0.14, "triangle", 0.03);
      return;
    }
    node.confirmed = true;
    const otherIndex = bridge.a === nodeIndex ? bridge.b : bridge.a;
    setMessage(game.nodes[otherIndex].confirmed
      ? "Both filters sing in tune. The bridge is stabilised!"
      : "Filter locked. Travel to its partner and align the other end.", 2.6);
    game.score += 100;
    playTone(660, 0.11, "sine", 0.055);
    if (game.nodes[bridge.a].confirmed && game.nodes[bridge.b].confirmed) {
      game.bridges[bridgeIndex].stable = true;
      game.bridges[bridgeIndex].pulse = 1;
      game.score += 250;
      playTone(880, 0.2, "sine", 0.07);
      if (game.bridges.every(item => item.stable)) {
        game.score += Math.max(0, Math.round((game.spec.pressureLimit - game.pressure) * 5));
        screen = currentLevel === 0 ? "levelClear" : "victory";
        transition = 0;
      }
    }
  }

  function restartLevel() {
    if (game) startLevel(currentLevel);
  }

  function update(dt) {
    elapsed += dt;
    transition = Math.min(1, transition + dt * 2.6);
    if (messageTime > 0) messageTime = Math.max(0, messageTime - dt);
    if (!game || screen !== "playing") return;
    game.time += dt;
    if (game.pressure >= game.spec.pressureLimit) {
      game.failureReason = "pressure";
      screen = "defeat";
      transition = 0;
      playTone(110, 0.55, "sawtooth", 0.055);
      return;
    }
    game.pressure = Math.max(0, game.pressure - game.spec.pressureFall * dt);
    game.bridges.forEach(bridge => bridge.pulse = Math.max(0, bridge.pulse - dt * 0.55));
  }

  function pathRoundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function panel(x, y, w, h, radius = 16, fill = "rgba(25,23,42,.92)", stroke = "rgba(232,194,123,.22)") {
    pathRoundRect(x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function text(str, x, y, size, color, options = {}) {
    ctx.fillStyle = color;
    ctx.font = `${options.weight || 500} ${size}px ${options.family || "Manrope, sans-serif"}`;
    ctx.textAlign = options.align || "left";
    ctx.textBaseline = options.baseline || "middle";
    if (options.letterSpacing && ctx.letterSpacing !== undefined) ctx.letterSpacing = `${options.letterSpacing}px`;
    ctx.fillText(str, x, y, options.maxWidth);
    if (options.letterSpacing && ctx.letterSpacing !== undefined) ctx.letterSpacing = "0px";
  }

  function wrappedText(str, x, y, maxWidth, lineHeight, size, color, options = {}) {
    ctx.font = `${options.weight || 400} ${size}px ${options.family || "Manrope, sans-serif"}`;
    const words = str.split(/\s+/);
    let line = "";
    let lineIndex = 0;
    words.forEach(word => {
      const testLine = line ? `${line} ${word}` : word;
      if (ctx.measureText(testLine).width > maxWidth && line) {
        text(line, x, y + lineIndex * lineHeight, size, color, options);
        line = word;
        lineIndex += 1;
      } else line = testLine;
    });
    if (line) text(line, x, y + lineIndex * lineHeight, size, color, options);
    return lineIndex + 1;
  }

  function addButton(label, x, y, w, h, action, style = "primary", detail = "") {
    const hover = pointer.x >= x && pointer.x <= x + w && pointer.y >= y && pointer.y <= y + h;
    const fills = {
      primary: hover ? "#f0d394" : "#dfb970",
      secondary: hover ? "rgba(232,194,123,.18)" : "rgba(232,194,123,.09)",
      teal: hover ? "#7ce9d6" : "#5ccfbe",
      danger: hover ? "#fb9185" : "#e97572"
    };
    pathRoundRect(x, y, w, h, 9);
    ctx.fillStyle = fills[style];
    ctx.fill();
    ctx.strokeStyle = style === "primary" || style === "teal" ? "rgba(255,255,255,.28)" : "rgba(232,194,123,.38)";
    ctx.lineWidth = 1;
    ctx.stroke();
    const ink = style === "secondary" ? COLORS.pale : "#211827";
    text(label, x + (detail ? 19 : w / 2), y + h / 2 - (detail ? 4 : 0), 14, ink, { weight: 800, align: detail ? "left" : "center", letterSpacing: .5 });
    if (detail) text(detail, x + 19, y + h / 2 + 11, 9, style === "secondary" ? COLORS.muted : "#604c39", { family: "DM Mono, monospace" });
    buttons.push({ x, y, w, h, action });
  }

  function drawBackground() {
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, "#171326");
    gradient.addColorStop(.58, "#21192d");
    gradient.addColorStop(1, "#100f1c");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(650, 310, 30, 650, 330, 580);
    glow.addColorStop(0, "rgba(89,65,112,.26)");
    glow.addColorStop(1, "rgba(19,15,30,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#141222";
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(140, 0); ctx.lineTo(85, 360); ctx.lineTo(0, 420); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(W, 0); ctx.lineTo(1140, 0); ctx.lineTo(1195, 360); ctx.lineTo(W, 420); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(232,194,123,.12)";
    ctx.lineWidth = 2;
    [0, 1].forEach(side => {
      const x = side ? 1190 : 90;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (side ? 35 : -35), 345); ctx.stroke();
      for (let i = 0; i < 7; i += 1) {
        ctx.beginPath(); ctx.moveTo(side ? x - 12 : x + 12, 38 + i * 44); ctx.lineTo(side ? x + 8 : x - 8, 38 + i * 44); ctx.stroke();
      }
    });

    drawClock(104, 151, 59, elapsed * .18, .72);
    drawClock(1170, 141, 42, -elapsed * .22, .58);
    drawGear(260, 231, 39, elapsed * .1, .32);
    drawGear(1028, 222, 29, -elapsed * .13, .32);
    drawPendulum(190, 240, elapsed * 1.06, .82);
    drawPendulum(1091, 236, elapsed * .88 + 1.2, .7);

    ctx.fillStyle = "#191523";
    ctx.beginPath(); ctx.moveTo(0, 570); ctx.lineTo(120, 532); ctx.lineTo(245, 567); ctx.lineTo(390, 535); ctx.lineTo(515, 568); ctx.lineTo(730, 532); ctx.lineTo(865, 565); ctx.lineTo(1030, 532); ctx.lineTo(1175, 566); ctx.lineTo(1280, 536); ctx.lineTo(1280, 720); ctx.lineTo(0, 720); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(232,194,123,.10)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 570); ctx.lineTo(120, 532); ctx.lineTo(245, 567); ctx.lineTo(390, 535); ctx.lineTo(515, 568); ctx.lineTo(730, 532); ctx.lineTo(865, 565); ctx.lineTo(1030, 532); ctx.lineTo(1175, 566); ctx.lineTo(1280, 536); ctx.stroke();
  }

  function drawClock(cx, cy, r, angle, alpha) {
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.arc(cx, cy, r + 8, 0, TAU);
    ctx.fillStyle = "#272034"; ctx.fill();
    ctx.strokeStyle = "rgba(232,194,123,.42)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = "#171625"; ctx.fill();
    ctx.strokeStyle = "rgba(232,194,123,.24)"; ctx.lineWidth = 1; ctx.stroke();
    for (let i = 0; i < 12; i += 1) {
      const a = i * TAU / 12;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.lineTo(cx + Math.cos(a) * (r - (i % 3 ? 10 : 14)), cy + Math.sin(a) * (r - (i % 3 ? 10 : 14)));
      ctx.strokeStyle = "rgba(232,194,123,.55)"; ctx.lineWidth = i % 3 ? 1 : 2; ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(angle) * r * .52, cy + Math.sin(angle) * r * .52);
    ctx.strokeStyle = "#e8c27b"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(angle * 4.7) * r * .78, cy + Math.sin(angle * 4.7) * r * .78);
    ctx.strokeStyle = "rgba(96,219,201,.88)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, TAU); ctx.fillStyle = COLORS.gold; ctx.fill();
    ctx.restore();
  }

  function drawGear(cx, cy, r, rotation, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(cx, cy); ctx.rotate(rotation);
    ctx.strokeStyle = "rgba(232,194,123,.8)"; ctx.lineWidth = 2;
    for (let i = 0; i < 12; i += 1) {
      ctx.save(); ctx.rotate(i * TAU / 12); ctx.beginPath(); ctx.moveTo(r - 1, 0); ctx.lineTo(r + 8, 0); ctx.stroke(); ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * .62, 0, TAU); ctx.strokeStyle = "rgba(232,194,123,.45)"; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * .18, 0, TAU); ctx.fillStyle = "rgba(232,194,123,.45)"; ctx.fill();
    ctx.restore();
  }

  function drawPendulum(x, y, angle, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(Math.sin(angle) * .32);
    ctx.strokeStyle = "rgba(232,194,123,.35)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 94); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 104, 11, 0, TAU); ctx.fillStyle = "#886b49"; ctx.fill();
    ctx.strokeStyle = "rgba(232,194,123,.68)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 104, 4, 0, TAU); ctx.fillStyle = COLORS.gold; ctx.fill();
    ctx.restore();
  }

  function drawTopLabel() {
    text("CHIMEGLASS", 36, 29, 11, COLORS.gold, { weight: 800, letterSpacing: 2.8 });
    text("THE HIDDEN SPECTRUM", 36, 47, 8, "#9d95aa", { weight: 600, letterSpacing: 2 });
    if (screen === "playing" && game) {
      text(`ATELIER  /  ${currentLevel + 1} — ${game.spec.name}`, 1244, 37, 10, "#b2aebe", { align: "right", family: "DM Mono, monospace" });
    } else {
      text("AN OPTICAL PUZZLE", 1244, 37, 9, "#908b9c", { align: "right", family: "DM Mono, monospace" });
    }
    ctx.strokeStyle = "rgba(232,194,123,.18)";
    ctx.beginPath(); ctx.moveTo(34, 66); ctx.lineTo(1246, 66); ctx.stroke();
  }

  function drawPrismMark(x, y, size) {
    ctx.save(); ctx.translate(x, y);
    ctx.shadowColor = "rgba(96,219,201,.65)"; ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.moveTo(0, -size); ctx.lineTo(size * .66, -size * .15); ctx.lineTo(size * .52, size * .82);
    ctx.lineTo(-size * .52, size * .82); ctx.lineTo(-size * .66, -size * .15); ctx.closePath();
    const g = ctx.createLinearGradient(-size, -size, size, size);
    g.addColorStop(0, "rgba(96,219,201,.34)"); g.addColorStop(.48, "rgba(168,145,250,.3)"); g.addColorStop(1, "rgba(232,194,123,.35)");
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = "rgba(234,222,255,.82)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(0, size * .82); ctx.moveTo(-size * .66, -size * .15); ctx.lineTo(size * .52, size * .82); ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.stroke();
    ctx.restore();
  }

  function drawTitle() {
    drawPrismMark(640, 210, 64);
    text("THE HIDDEN", 640, 305, 15, "#c8bdce", { align: "center", weight: 600, letterSpacing: 7 });
    text("SPECTRUM", 640, 366, 53, COLORS.pale, { align: "center", weight: 700, family: "Playfair Display, Georgia, serif", letterSpacing: 2 });
    text("CHIMEGLASS", 640, 408, 11, COLORS.gold, { align: "center", weight: 700, letterSpacing: 5 });
    text("An apprentice clockmaker. A bridge made of light.", 640, 449, 14, "#c0bbc8", { align: "center", weight: 500 });
    text("Tune the hidden stress lines before the tower runs hot.", 640, 473, 12, "#908b9c", { align: "center" });
    addButton("BEGIN YOUR APPRENTICESHIP", 450, 523, 380, 54, () => startLevel(0), "primary");
    addButton("HOW TO PLAY", 450, 591, 184, 42, () => { screen = "instructions"; transition = 0; }, "secondary");
    addButton("SOUND: " + (muted ? "OFF" : "ON"), 646, 591, 184, 42, toggleMute, "secondary");
    text("TWO CHAMBERS  ·  ONE FRAGILE MECHANISM", 640, 665, 9, "#777184", { align: "center", family: "DM Mono, monospace", letterSpacing: 1.4 });
  }

  function drawInstructions() {
    panel(230, 114, 820, 514, 18);
    text("FIELD NOTES", 270, 155, 10, COLORS.gold, { weight: 700, letterSpacing: 2.5 });
    text("Read the light. Mind the pressure.", 270, 194, 29, COLORS.pale, { weight: 600, family: "Playfair Display, Georgia, serif" });
    wrappedText("Hidden stress lines appear when both filters match their marks. Confirm only when aligned: wrong confirmations strain the span.", 270, 231, 685, 19, 13, "#bdb8c6");
    const cards = [
      { y: 280, key: "A / D", alt: "←  →  ↑  ↓", title: "TURN THE FILTER", body: "Rotate the selected dial by 15°.\nEvery turn adds pressure." },
      { y: 365, key: "CLICK", alt: "SPACE", title: "SELECT + CONFIRM", body: "Click a neighboring station to travel.\nSpace locks a correctly aligned filter." },
      { y: 450, key: "WAIT", alt: "P / ESC", title: "WATCH THE CHAMBER", body: "Pressure slowly cools. In chamber two,\nwait for the cuckoo weights to pass." }
    ];
    cards.forEach((card, i) => {
      panel(270, card.y, 740, 68, 11, "rgba(255,255,255,.025)", "rgba(255,255,255,.07)");
      panel(286, card.y + 13, 85, 42, 8, "rgba(232,194,123,.10)", "rgba(232,194,123,.22)");
      text(card.key, 328, card.y + 28, 12, COLORS.gold, { align: "center", weight: 800, family: "DM Mono, monospace" });
      text(card.alt, 328, card.y + 48, 9, "#8d8998", { align: "center", family: "DM Mono, monospace" });
      text(card.title, 389, card.y + 21, 10, "#e5d8c6", { weight: 800, letterSpacing: .8 });
      text(card.body.split("\n")[0], 389, card.y + 41, 10, "#a9a4b0");
      text(card.body.split("\n")[1], 389, card.y + 56, 10, "#a9a4b0");
      if (i === 0) text("Q / E also rotate", 990, card.y + 42, 8, "#807b8a", { align: "right" });
    });
    text("CLEAR BOTH BRIDGE ENDS  →  REVEAL THE STRESS LINES  →  STABILISE THE SPAN", 640, 552, 9, "#9a94a5", { align: "center", family: "DM Mono, monospace" });
    addButton("BACK", 270, 576, 150, 40, () => { screen = "title"; transition = 0; }, "secondary");
    addButton("START LESSON", 810, 576, 200, 40, () => startLevel(0), "primary");
  }

  function drawGauge(x, y, w, h, label, value, max, color, caption) {
    panel(x, y, w, h, 12, "rgba(24,22,39,.88)", "rgba(232,194,123,.16)");
    text(label, x + 15, y + 17, 8, "#9e99a8", { weight: 800, letterSpacing: 1.6 });
    text(caption, x + w - 15, y + 17, 8, "#827d8c", { align: "right", family: "DM Mono, monospace" });
    pathRoundRect(x + 15, y + 31, w - 30, 9, 5);
    ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fill();
    const amount = Math.max(0, Math.min(1, value / max));
    const fillWidth = Math.max(0, (w - 30) * amount);
    if (fillWidth > 0) {
      pathRoundRect(x + 15, y + 31, fillWidth, 9, 5);
      const g = ctx.createLinearGradient(x + 15, 0, x + w - 15, 0);
      g.addColorStop(0, color); g.addColorStop(1, amount > .75 ? COLORS.red : color);
      ctx.fillStyle = g; ctx.fill();
      if (amount > .75 && Math.sin(elapsed * 11) > 0) {
        ctx.shadowColor = COLORS.red; ctx.shadowBlur = 10; ctx.fill(); ctx.shadowBlur = 0;
      }
    }
    text(`${Math.round(value)} / ${max}`, x + w - 15, y + 56, 9, amount > .75 ? COLORS.red : "#d1c9d7", { align: "right", family: "DM Mono, monospace" });
  }

  function drawControlsBar() {
    panel(36, 642, 1208, 46, 10, "rgba(19,17,31,.88)", "rgba(232,194,123,.13)");
    const controls = [
      ["A / D  ·  ARROWS", "ROTATE"],
      ["Q / E", "TURN"],
      ["CLICK", "TRAVEL"],
      ["SPACE", "CONFIRM"],
      ["P / ESC", "PAUSE"],
      ["R", "RESTART"]
    ];
    let x = 56;
    controls.forEach(([key, label], i) => {
      text(key, x, 659, 9, "#ead5ad", { weight: 700, family: "DM Mono, monospace" });
      text(label, x, 675, 7, "#807b8d", { weight: 600, letterSpacing: .9 });
      x += i === 0 ? 231 : i === 1 ? 147 : 167;
    });
    text(muted ? "♪ OFF" : "♪ ON", 1220, 665, 9, muted ? "#8f8998" : COLORS.gold, { align: "right", weight: 700 });
  }

  function drawRailAndRoutes() {
    if (!game) return;
    const positions = game.spec.positions;
    const links = game.spec.routes;
    ctx.lineCap = "round";
    links.forEach(([a, b], routeIndex) => {
      const p1 = positions[a], p2 = positions[b];
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y + 37); ctx.lineTo(p2.x, p2.y + 37);
      ctx.strokeStyle = "rgba(215,180,118,.2)"; ctx.lineWidth = 5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y + 39); ctx.lineTo(p2.x, p2.y + 39);
      ctx.strokeStyle = "rgba(232,194,123,.22)"; ctx.lineWidth = 1; ctx.stroke();
      if (game.spec.weights.some(weight => weight.route === routeIndex)) {
        const weight = game.spec.weights.find(item => item.route === routeIndex);
        const blocked = !canRoute(a, b);
        const phase = (game.time * weight.speed + weight.phase) % 1;
        const eased = .5 - .5 * Math.cos(phase * TAU);
        const x = p1.x + (p2.x - p1.x) * eased;
        const y = p1.y + 29 + Math.sin(game.time * 2 + weight.phase) * 13;
        drawWeight(x, y, blocked);
      }
    });
  }

  function drawWeight(x, y, blocked) {
    ctx.save(); ctx.translate(x, y);
    ctx.shadowColor = blocked ? "rgba(250,113,110,.7)" : "rgba(232,194,123,.5)"; ctx.shadowBlur = 13;
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(13, -2); ctx.lineTo(9, 13); ctx.lineTo(-9, 13); ctx.lineTo(-13, -2); ctx.closePath();
    const gradient = ctx.createLinearGradient(-10, -14, 12, 12);
    gradient.addColorStop(0, "#f1d58d"); gradient.addColorStop(.52, "#b28256"); gradient.addColorStop(1, "#553c48");
    ctx.fillStyle = gradient; ctx.fill(); ctx.shadowBlur = 0;
    ctx.strokeStyle = blocked ? COLORS.red : "#f2d89e"; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -1, 3, 0, TAU); ctx.fillStyle = "#3c2938"; ctx.fill();
    ctx.restore();
  }

  function drawBridge(bridge, bridgeIndex) {
    const p1 = game.spec.positions[bridge.a];
    const p2 = game.spec.positions[bridge.b];
    const stable = game.bridges[bridgeIndex].stable;
    const pulse = game.bridges[bridgeIndex].pulse;
    const y = p1.y - 44;
    const x1 = p1.x + 47;
    const x2 = p2.x - 47;
    const gradient = ctx.createLinearGradient(x1, y, x2, y);
    gradient.addColorStop(0, stable ? "rgba(96,219,201,.22)" : "rgba(124,159,188,.07)");
    gradient.addColorStop(.5, stable ? `rgba(96,219,201,${.34 + pulse * .32})` : "rgba(153,137,198,.10)");
    gradient.addColorStop(1, stable ? "rgba(96,219,201,.22)" : "rgba(124,159,188,.07)");
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y);
    ctx.strokeStyle = gradient; ctx.lineWidth = 11; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y);
    ctx.strokeStyle = stable ? COLORS.teal : "rgba(206,221,238,.35)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1 + 8, y - 2); ctx.lineTo(x2 - 8, y - 2);
    ctx.strokeStyle = stable ? "rgba(220,255,246,.7)" : "rgba(207,227,243,.28)"; ctx.lineWidth = 1; ctx.stroke();

    const leftNode = game.nodes[bridge.a];
    const rightNode = game.nodes[bridge.b];
    const allAligned = isAligned(leftNode) && isAligned(rightNode);
    const reveal = stable ? 1 : allAligned ? 0.88 : 0.14;
    if (reveal > .2) {
      ctx.save();
      ctx.globalAlpha = stable ? .9 : .4;
      ctx.shadowColor = stable ? COLORS.teal : `hsl(${bridge.hue}, 95%, 73%)`;
      ctx.shadowBlur = stable ? 13 : 7;
      ctx.beginPath();
      ctx.moveTo(x1 + 12, y + 2);
      const mid = (x1 + x2) / 2;
      ctx.lineTo(mid - 52, y - (stable ? 15 : 9));
      ctx.lineTo(mid - 19, y + (stable ? 8 : 5));
      ctx.lineTo(mid + 9, y - (stable ? 17 : 10));
      ctx.lineTo(mid + 38, y + (stable ? 4 : 2));
      ctx.lineTo(x2 - 12, y - 3);
      ctx.strokeStyle = stable ? COLORS.teal : `hsl(${bridge.hue}, 95%, 73%)`;
      ctx.lineWidth = stable ? 2 : 1.5; ctx.stroke(); ctx.restore();
    }
    text(bridge.label, (x1 + x2) / 2, y - 27, 8, stable ? COLORS.teal : "#9c96a7", { align: "center", weight: 700, letterSpacing: 1.2 });
    if (stable) {
      ctx.beginPath(); ctx.arc((x1 + x2) / 2, y, 16, 0, TAU);
      ctx.strokeStyle = `rgba(96,219,201,${.2 + pulse * .45})`; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  function drawFilter(node, index, position) {
    const isSelected = index === game.selected;
    const bridgeIndex = bridgeForNode(index);
    const bridgeStable = game.bridges[bridgeIndex].stable;
    const x = position.x;
    const y = position.y;
    const color = game.spec.bridges[bridgeIndex].hue;
    const radius = isSelected ? 39 : 34;
    if (isSelected) {
      ctx.beginPath(); ctx.arc(x, y, radius + 10 + Math.sin(elapsed * 3) * 2, 0, TAU);
      ctx.strokeStyle = "rgba(232,194,123,.32)"; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, radius + 5, 0, TAU);
    ctx.fillStyle = "#292339"; ctx.fill();
    ctx.strokeStyle = node.confirmed ? COLORS.teal : isSelected ? COLORS.gold : "rgba(232,194,123,.35)";
    ctx.lineWidth = isSelected ? 2 : 1.3; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, radius - 3, 0, TAU);
    const dial = ctx.createRadialGradient(x - 9, y - 10, 4, x, y, radius);
    dial.addColorStop(0, "#39314c"); dial.addColorStop(1, "#151422");
    ctx.fillStyle = dial; ctx.fill();

    for (let tick = 0; tick < 24; tick += 1) {
      const angle = tick * TAU / 24 - Math.PI / 2;
      const major = tick % 3 === 0;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(angle) * (radius - 7), y + Math.sin(angle) * (radius - 7));
      ctx.lineTo(x + Math.cos(angle) * (radius - (major ? 12 : 9)), y + Math.sin(angle) * (radius - (major ? 12 : 9)));
      ctx.strokeStyle = major ? "rgba(232,194,123,.7)" : "rgba(200,192,210,.32)";
      ctx.lineWidth = major ? 1.2 : .7; ctx.stroke();
    }

    const targetAngle = (node.target - 90) * Math.PI / 180;
    ctx.save(); ctx.translate(x, y); ctx.rotate(targetAngle);
    ctx.beginPath(); ctx.moveTo(0, -radius - 10); ctx.lineTo(-5, -radius - 1); ctx.lineTo(5, -radius - 1); ctx.closePath();
    ctx.fillStyle = COLORS.gold; ctx.shadowColor = COLORS.gold; ctx.shadowBlur = 8; ctx.fill(); ctx.restore();

    const actual = (node.angle - 90) * Math.PI / 180;
    const aligned = isAligned(node);
    ctx.save(); ctx.translate(x, y); ctx.rotate(actual);
    ctx.shadowColor = aligned ? COLORS.teal : `hsl(${color}, 85%, 70%)`; ctx.shadowBlur = aligned ? 10 : 5;
    ctx.beginPath(); ctx.moveTo(0, -radius + 7); ctx.lineTo(-3.5, 0); ctx.lineTo(0, 8); ctx.lineTo(3.5, 0); ctx.closePath();
    ctx.fillStyle = node.confirmed ? COLORS.teal : `hsl(${color}, 75%, 70%)`; ctx.fill(); ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fillStyle = "#ead8a8"; ctx.fill();

    text(`FILTER ${String(index + 1).padStart(2, "0")}`, x, y + 57, 8, isSelected ? COLORS.gold : "#a8a2b1", { align: "center", weight: 800, family: "DM Mono, monospace" });
    text(`${Math.round(node.angle)}°`, x, y + 71, 10, aligned ? COLORS.teal : COLORS.pale, { align: "center", weight: 700, family: "DM Mono, monospace" });
    text(`TARGET ${node.target}°`, x, y + 88, 7, "#928c9c", { align: "center", family: "DM Mono, monospace" });

    if (node.confirmed) {
      ctx.beginPath(); ctx.arc(x + 30, y - 29, 8, 0, TAU);
      ctx.fillStyle = COLORS.teal; ctx.fill();
      text("✓", x + 30, y - 28, 10, "#13252a", { align: "center", weight: 900 });
    }
    if (bridgeStable) {
      ctx.beginPath(); ctx.arc(x, y, radius + 14 + Math.sin(elapsed * 4) * 2, 0, TAU);
      ctx.strokeStyle = "rgba(96,219,201,.27)"; ctx.lineWidth = 1.2; ctx.stroke();
    }
  }

  function drawAvatar() {
    const p = game.spec.positions[game.avatar];
    const bob = Math.sin(elapsed * 4) * 2;
    const x = p.x;
    const y = p.y + 110 + bob;
    ctx.save(); ctx.translate(x, y);
    ctx.beginPath(); ctx.ellipse(0, 18, 15, 4, 0, 0, TAU); ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fill();
    ctx.beginPath(); ctx.arc(0, -2, 9, 0, TAU); ctx.fillStyle = "#d9b786"; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-11, 16); ctx.lineTo(-7, 2); ctx.lineTo(7, 2); ctx.lineTo(11, 16); ctx.closePath();
    const coat = ctx.createLinearGradient(-10, 0, 10, 10); coat.addColorStop(0, "#71bcb1"); coat.addColorStop(1, "#436e78");
    ctx.fillStyle = coat; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-10, -7); ctx.lineTo(-8, -15); ctx.lineTo(0, -21); ctx.lineTo(8, -15); ctx.lineTo(10, -7); ctx.closePath();
    ctx.fillStyle = COLORS.gold; ctx.fill();
    ctx.beginPath(); ctx.arc(0, -1, 2, 0, TAU); ctx.fillStyle = "#f4e5be"; ctx.fill();
    ctx.restore();
  }

  function drawGameplay() {
    drawGauge(36, 84, 235, 77, "MECHANISM PRESSURE", game.pressure, game.spec.pressureLimit, COLORS.orange, "VENTING");
    panel(286, 84, 238, 77, 12, "rgba(24,22,39,.88)", "rgba(232,194,123,.16)");
    text("BRIDGES STABILISED", 302, 102, 8, "#9e99a8", { weight: 800, letterSpacing: 1.4 });
    const stableCount = game.bridges.filter(item => item.stable).length;
    text(`${stableCount} / ${game.bridges.length}`, 302, 131, 22, COLORS.pale, { weight: 700, family: "Playfair Display, Georgia, serif" });
    game.bridges.forEach((bridge, i) => {
      ctx.beginPath(); ctx.arc(485 + i * 12, 130, 3.2, 0, TAU);
      ctx.fillStyle = game.bridges[i].stable ? COLORS.teal : "rgba(255,255,255,.16)"; ctx.fill();
    });
    drawSpanStatus(540, 84);
    panel(1018, 84, 226, 77, 12, "rgba(24,22,39,.88)", "rgba(232,194,123,.16)");
    text("APPRENTICE'S SCORE", 1034, 102, 8, "#9e99a8", { weight: 800, letterSpacing: 1.4 });
    text(String(game.score).padStart(5, "0"), 1034, 132, 22, COLORS.gold, { weight: 700, family: "DM Mono, monospace" });
    text(`MOVES ${String(game.rotations).padStart(2, "0")}`, 1227, 132, 8, "#aaa5b3", { align: "right", family: "DM Mono, monospace" });

    text(game.spec.subtitle, 640, 189, 12, "#bbb5c4", { align: "center", weight: 500 });
    drawRailAndRoutes();
    game.spec.bridges.forEach((bridge, i) => drawBridge(bridge, i));
    game.spec.positions.forEach((position, i) => {
      const isSelected = game.selected === i;
      const bridgeIndex = bridgeForNode(i);
      const stable = game.bridges[bridgeIndex].stable;
      const beamAngle = (game.nodes[i].angle - 90) * Math.PI / 180;
      const beamX = position.x + Math.cos(beamAngle) * 44;
      const beamY = position.y + Math.sin(beamAngle) * 34;
      ctx.beginPath(); ctx.moveTo(position.x, position.y); ctx.lineTo(beamX, beamY);
      ctx.strokeStyle = stable ? "rgba(96,219,201,.7)" : `hsla(${game.spec.bridges[bridgeIndex].hue}, 85%, 70%, .26)`;
      ctx.lineWidth = 2; ctx.stroke();
      drawFilter(game.nodes[i], i, position);
      if (isSelected) {
        ctx.beginPath(); ctx.arc(position.x, position.y + 105, 3, 0, TAU);
        ctx.fillStyle = COLORS.gold; ctx.fill();
      }
    });
    drawAvatar();
    const lowerMessage = messageTime > 0 ? message : (game.nodes[game.selected].confirmed ? "This end is set. Click the neighboring filter to continue." : "Match the colored needle to the gold tick. Then press SPACE.");
    panel(358, 558, 564, 48, 10, "rgba(17,15,28,.82)", "rgba(232,194,123,.17)");
    text(lowerMessage, 640, 582, 10, messageTime > 0 ? COLORS.pale : "#bcb6c5", { align: "center", weight: messageTime > 0 ? 700 : 500 });
    drawControlsBar();
  }

  function drawOverlay(title, subtitle, variant = "gold") {
    ctx.fillStyle = "rgba(10,9,18,.74)";
    ctx.fillRect(0, 66, W, H - 66);
    panel(350, 181, 580, 355, 18, "rgba(26,23,42,.97)", "rgba(232,194,123,.37)");
    const accent = variant === "red" ? COLORS.red : variant === "teal" ? COLORS.teal : COLORS.gold;
    ctx.beginPath(); ctx.arc(640, 239, 30, 0, TAU);
    ctx.fillStyle = variant === "red" ? "rgba(250,113,110,.13)" : variant === "teal" ? "rgba(96,219,201,.13)" : "rgba(232,194,123,.13)";
    ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.stroke();
    text(variant === "red" ? "!" : variant === "teal" ? "✦" : "Ⅱ", 640, 239, 21, accent, { align: "center", weight: 700 });
    text(title, 640, 296, 28, COLORS.pale, { align: "center", weight: 600, family: "Playfair Display, Georgia, serif" });
    wrappedText(subtitle, 640, 331, 430, 18, 11, "#b7b1c0", { align: "center" });
    if (game) {
      const stable = game.bridges.filter(item => item.stable).length;
      text(`BRIDGES ${stable}/${game.bridges.length}     SCORE ${String(game.score).padStart(5, "0")}`, 640, 388, 9, "#a39dad", { align: "center", family: "DM Mono, monospace" });
    }
    if (screen === "paused") {
      addButton("RESUME", 416, 436, 210, 48, () => { screen = "playing"; playTone(520, .08); }, "primary");
      addButton("RESTART LEVEL", 646, 436, 218, 48, restartLevel, "secondary");
      addButton("SOUND: " + (muted ? "OFF" : "ON"), 416, 494, 210, 34, toggleMute, "secondary");
      addButton("TITLE", 646, 494, 218, 34, goToTitle, "secondary");
    } else if (screen === "levelClear") {
      text("The first span glows steady. One more chamber awaits.", 640, 411, 10, COLORS.teal, { align: "center" });
      addButton("ENTER CUCKOO CHAMBER", 416, 456, 448, 49, () => startLevel(1), "teal");
      addButton("REPLAY LESSON", 416, 513, 210, 34, () => startLevel(0), "secondary");
      addButton("TITLE", 646, 513, 218, 34, goToTitle, "secondary");
    } else if (screen === "victory") {
      text("The hidden spectrum rings through the tower.", 640, 411, 10, COLORS.teal, { align: "center" });
      addButton("PLAY AGAIN", 416, 456, 210, 49, () => startLevel(0), "teal");
      addButton("REPLAY CHAMBER", 646, 456, 218, 49, () => startLevel(1), "secondary");
      addButton("TITLE", 531, 513, 218, 34, goToTitle, "secondary");
    } else {
      if (game.failureReason === "bridge") {
        text("Too many misaligned confirmations strained the glass until it fractured.", 640, 411, 10, "#e8a4a0", { align: "center" });
      } else {
        text("Let the mechanism cool, then try a calmer rhythm.", 640, 411, 10, "#e8a4a0", { align: "center" });
      }
      addButton("TRY AGAIN", 416, 456, 210, 49, restartLevel, "danger");
      addButton("REPLAY LESSON", 646, 456, 218, 49, () => startLevel(0), "secondary");
      addButton("TITLE", 531, 513, 218, 34, goToTitle, "secondary");
    }
  }

  function draw() {
    buttons = [];
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawBackground();
    drawTopLabel();
    if (screen === "title") drawTitle();
    else if (screen === "instructions") drawInstructions();
    else if (game) {
      drawGameplay();
      if (screen === "paused") drawOverlay("A MOMENT'S PAUSE", "The clock waits with you. Take a breath before the next adjustment.");
      if (screen === "levelClear") drawOverlay("A BRIDGE REMEMBERED", "The first glass span is stable. The cuckoo chamber is still waiting.", "teal");
      if (screen === "victory") drawOverlay("THE TOWER SINGS", "Every hidden line is revealed. You have brought the old clock back into harmony.", "teal");
      if (screen === "defeat") drawOverlay(game.failureReason === "bridge" ? "A SPAN HAS FRACTURED" : "THE MECHANISM OVERHEATED",
        game.failureReason === "bridge" ? "Repeated misaligned confirmations drained the active span's integrity." : "The pressure reached its redline before the last bridge was stabilised.", "red");
    }
    if (transition < 1) {
      ctx.fillStyle = `rgba(10,9,18,${(1 - transition) * .38})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function frame(timestamp) {
    const now = timestamp / 1000;
    const dt = lastTime ? Math.min(.05, now - lastTime) : 0;
    lastTime = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  function resize() {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * pixelRatio);
    canvas.height = Math.round(H * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (W / rect.width),
      y: (event.clientY - rect.top) * (H / rect.height)
    };
  }

  function onPointerMove(event) {
    pointer = canvasPoint(event);
  }

  function onClick(event) {
    canvas.focus();
    const point = canvasPoint(event);
    const button = buttons.slice().reverse().find(item =>
      point.x >= item.x && point.x <= item.x + item.w && point.y >= item.y && point.y <= item.y + item.h);
    if (button) {
      button.action();
      return;
    }
    if (screen !== "playing" || !game) return;
    let nearest = -1;
    let distance = 55;
    game.spec.positions.forEach((position, index) => {
      const d = Math.hypot(point.x - position.x, point.y - position.y);
      if (d < distance) { nearest = index; distance = d; }
    });
    if (nearest >= 0) moveToNode(nearest);
  }

  function pauseGame() {
    if (screen === "playing") {
      priorScreen = screen;
      screen = "paused";
      playTone(270, .1, "triangle", .03);
    } else if (screen === "paused") {
      screen = priorScreen;
      playTone(500, .08);
    }
  }

  function onKeyDown(event) {
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "a", "d", "q", "e", "p", "escape", "r", "enter", "m"].includes(key)) {
      event.preventDefault();
    }
    if (keysDown.has(key)) return;
    keysDown.add(key);
    if (key === "p" || key === "escape") {
      if (screen === "playing" || screen === "paused") pauseGame();
      else if (screen === "instructions") screen = "title";
      return;
    }
    if (key === "m") { toggleMute(); return; }
    if (key === "r") { restartLevel(); return; }
    if (screen === "title") {
      if (key === "enter" || key === " ") startLevel(0);
      return;
    }
    if (screen === "instructions") {
      if (key === "enter") startLevel(0);
      return;
    }
    if (screen !== "playing") return;
    if (key === "a" || key === "arrowleft" || key === "arrowdown" || key === "q") rotateSelected(-1);
    else if (key === "d" || key === "arrowright" || key === "arrowup" || key === "e") rotateSelected(1);
    else if (key === " ") confirmAlignment();
  }

  function onKeyUp(event) {
    keysDown.delete(event.key.toLowerCase());
  }

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", () => { pointer = { x: -1, y: -1 }; });
  canvas.addEventListener("click", onClick);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => keysDown.clear());
  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);

  window.Chimeglass = {
    startLevel,
    getState: () => ({ screen, currentLevel, pressure: game && game.pressure, score: game && game.score,
      nodes: game && game.nodes.map(node => ({ angle: node.angle, target: node.target, confirmed: node.confirmed })),
      bridges: game && game.bridges.map(bridge => bridge.stable), selected: game && game.selected,
      time: game && game.time, muted }),
    confirmAlignment,
    rotateSelected,
    moveToNode,
    toggleMute
  };
})();

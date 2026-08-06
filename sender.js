(async function () {
  const fileInput = document.getElementById("fileInput");
  const filepickLabel = document.getElementById("filepickLabel");
  const pickerCard = document.getElementById("pickerCard");
  const playerCard = document.getElementById("playerCard");
  const canvas = document.getElementById("qrCanvas");
  const ctx = canvas.getContext("2d");
  const frameBadge = document.getElementById("frameBadge");
  const progressLabel = document.getElementById("progressLabel");
  const loopLabel = document.getElementById("loopLabel");
  const progressFill = document.getElementById("progressFill");
  const speedSlider = document.getElementById("speedSlider");
  const speedVal = document.getElementById("speedVal");
  const playPauseBtn = document.getElementById("playPauseBtn");
  const restartBtn = document.getElementById("restartBtn");
  const newFileBtn = document.getElementById("newFileBtn");
  const fileMeta = document.getElementById("fileMeta");

  let frames = [];
  let frameMeta = []; // parallel array: {kind:'H'|'D'|'E', index?}
  let timer = null;
  let pos = 0;
  let loopCount = 1;
  let playing = false;

  function drawFrame(text) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const cell = Math.floor(300 / count) || 1;
    const size = cell * count;
    canvas.width = size;
    canvas.height = size;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    qr.renderTo2dContext(ctx, cell);
  }

  function renderCurrent() {
    if (!frames.length) return;
    const text = frames[pos];
    drawFrame(text);
    const meta = frameMeta[pos];
    if (meta.kind === "H") {
      frameBadge.textContent = "HEADER";
      frameBadge.className = "qr-frame-badge header";
    } else if (meta.kind === "E") {
      frameBadge.textContent = "END";
      frameBadge.className = "qr-frame-badge end";
    } else {
      frameBadge.textContent = `CHUNK ${meta.index + 1}`;
      frameBadge.className = "qr-frame-badge";
    }
    progressLabel.textContent = `frame ${pos + 1} / ${frames.length}`;
    loopLabel.textContent = `loop ${loopCount}`;
    progressFill.style.width = `${((pos + 1) / frames.length) * 100}%`;
  }

  function step() {
    pos++;
    if (pos >= frames.length) {
      pos = 0;
      loopCount++;
    }
    renderCurrent();
  }

  function play() {
    if (playing) return;
    playing = true;
    playPauseBtn.textContent = "Pause";
    const speed = parseInt(speedSlider.value, 10);
    timer = setInterval(step, speed);
  }

  function pause() {
    playing = false;
    playPauseBtn.textContent = "Resume";
    if (timer) clearInterval(timer);
    timer = null;
  }

  function restart() {
    pos = 0;
    loopCount = 1;
    renderCurrent();
    if (!playing) play();
  }

  playPauseBtn.addEventListener("click", () => (playing ? pause() : play()));
  restartBtn.addEventListener("click", restart);
  speedSlider.addEventListener("input", () => {
    speedVal.textContent = `${speedSlider.value} ms`;
    if (playing) {
      pause();
      play();
    }
  });

  newFileBtn.addEventListener("click", () => {
    pause();
    frames = [];
    frameMeta = [];
    playerCard.style.display = "none";
    pickerCard.style.display = "block";
    fileInput.value = "";
  });

  async function buildFrames(file) {
    fileMeta.textContent = "Reading & hashing file…";
    pickerCard.style.display = "none";
    playerCard.style.display = "block";

    const buf = new Uint8Array(await file.arrayBuffer());
    const chunkSize = DEFAULT_CHUNK_SIZE;
    const chunks = chunkBytes(buf, chunkSize);
    const hash = await sha256Hex(buf);

    frames = [];
    frameMeta = [];

    frames.push(makeHeaderFrame({
      totalChunks: chunks.length,
      chunkSize,
      totalSize: buf.length,
      hash,
      name: file.name || "file"
    }));
    frameMeta.push({ kind: "H" });

    chunks.forEach((c, i) => {
      frames.push(makeDataFrame({ index: i, totalChunks: chunks.length, bytes: c }));
      frameMeta.push({ kind: "D", index: i });
    });

    frames.push(makeEndFrame({ totalChunks: chunks.length, hash }));
    frameMeta.push({ kind: "E" });

    const kb = (buf.length / 1024).toFixed(1);
    const speed = parseInt(speedSlider.value, 10);
    const estSec = Math.round((frames.length * speed) / 1000);
    fileMeta.textContent = `${file.name}  •  ${kb} KB  •  ${chunks.length} chunks  •  ~${estSec}s per pass`;

    pos = -1;
    loopCount = 1;
    step();
    play();
  }

  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    if (!file) return;
    filepickLabel.classList.add("has-file");
    buildFrames(file);
  });

  // Handle incoming Web Share Target file (Android "Share to QR Beam")
  if (location.search.includes("shared=1")) {
    try {
      const shared = await qbGetSharedFile();
      if (shared && shared.file) {
        toast("Received shared file");
        await buildFrames(shared.file);
      }
    } catch (e) {
      // no shared file available, fall back to manual picker
    }
  }
})();

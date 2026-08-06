(function () {
  const startCard = document.getElementById("startCard");
  const startBtn = document.getElementById("startBtn");
  const scanCard = document.getElementById("scanCard");
  const video = document.getElementById("video");
  const hiddenCanvas = document.getElementById("hiddenCanvas");
  const hctx = hiddenCanvas.getContext("2d", { willReadFrequently: true });
  const scanHint = document.getElementById("scanHint");
  const statusLine = document.getElementById("statusLine");
  const progressLabel = document.getElementById("progressLabel");
  const pctLabel = document.getElementById("pctLabel");
  const progressFill = document.getElementById("progressFill");
  const chunkGrid = document.getElementById("chunkGrid");
  const resultCard = document.getElementById("resultCard");
  const resultLine = document.getElementById("resultLine");
  const downloadBtn = document.getElementById("downloadBtn");
  const resetBtn = document.getElementById("resetBtn");

  const MAX_GRID_DOTS = 400;

  let stream = null;
  let rafId = null;
  let scanning = false;

  // transfer state
  let totalChunks = null;
  let expectedHash = null;
  let fileName = "received_file";
  let chunkSize = null;
  let totalSize = null;
  let chunks = null; // Uint8Array[]
  let receivedCount = 0;
  let dots = [];
  let finalized = false;
  let downloadUrl = null;

  function resetState() {
    totalChunks = null;
    expectedHash = null;
    fileName = "received_file";
    chunkSize = null;
    totalSize = null;
    chunks = null;
    receivedCount = 0;
    dots = [];
    finalized = false;
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      downloadUrl = null;
    }
    chunkGrid.innerHTML = "";
    chunkGrid.style.display = "grid";
    progressLabel.textContent = "0 / 0 chunks";
    pctLabel.textContent = "0%";
    progressFill.style.width = "0%";
    statusLine.textContent = "no data yet";
    statusLine.className = "status-line";
    scanHint.textContent = "waiting for header code…";
    resultCard.style.display = "none";
  }

  function ensureChunkArray(n) {
    if (chunks && chunks.length === n) return;
    chunks = new Array(n).fill(null);
    receivedCount = 0;
    dots = [];
    chunkGrid.innerHTML = "";
    if (n <= MAX_GRID_DOTS) {
      chunkGrid.style.display = "grid";
      for (let i = 0; i < n; i++) {
        const d = document.createElement("div");
        d.className = "chunk-dot";
        chunkGrid.appendChild(d);
        dots.push(d);
      }
    } else {
      chunkGrid.style.display = "none";
    }
  }

  function updateProgressUI() {
    const n = totalChunks || 0;
    progressLabel.textContent = `${receivedCount} / ${n} chunks`;
    const pct = n ? Math.round((receivedCount / n) * 100) : 0;
    pctLabel.textContent = `${pct}%`;
    progressFill.style.width = `${pct}%`;
    scanHint.textContent = n ? `${receivedCount} / ${n} chunks received` : "waiting for header code…";
  }

  function markDot(i) {
    if (dots[i]) dots[i].classList.add("got");
  }

  async function tryFinalize() {
    if (finalized) return;
    if (totalChunks == null || receivedCount !== totalChunks) return;
    if (!chunks.every((c) => c !== null)) return;

    statusLine.textContent = "verifying checksum…";
    statusLine.className = "status-line";

    let combined = new Uint8Array(totalSize != null ? totalSize : chunks.reduce((a, c) => a + c.length, 0));
    let offset = 0;
    for (const c of chunks) {
      combined.set(c, offset);
      offset += c.length;
    }

    if (expectedHash) {
      const actualHash = await sha256Hex(combined);
      if (actualHash !== expectedHash) {
        statusLine.textContent = "checksum mismatch — one or more chunks corrupted, still scanning for good copies…";
        statusLine.className = "status-line err";
        // don't finalize; keep listening. A resend on the sender's loop may fix it
        // but the mismatched local data is unreliable, so drop it and wait for full re-receive
        chunks = new Array(totalChunks).fill(null);
        receivedCount = 0;
        dots.forEach((d) => d.classList.remove("got"));
        updateProgressUI();
        return;
      }
    }

    finalized = true;
    scanning = false;
    stopCamera();

    const blob = new Blob([combined], { type: guessMimeFromName(fileName) });
    downloadUrl = URL.createObjectURL(blob);
    const kb = (combined.length / 1024).toFixed(1);
    resultLine.textContent = `${fileName} • ${kb} KB • verified ✓`;
    resultCard.style.display = "block";
    statusLine.textContent = "transfer complete";
    statusLine.className = "status-line ok";

    downloadBtn.onclick = () => {
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
  }

  function handleFrameText(text) {
    const frame = parseFrame(text);
    if (!frame) return;

    if (frame.type === "H") {
      if (totalChunks !== frame.totalChunks || expectedHash !== frame.hash) {
        ensureChunkArray(frame.totalChunks);
      }
      totalChunks = frame.totalChunks;
      expectedHash = frame.hash;
      chunkSize = frame.chunkSize;
      totalSize = frame.totalSize;
      fileName = frame.name || fileName;
      updateProgressUI();
      tryFinalize();
      return;
    }

    if (frame.type === "E") {
      if (totalChunks == null) ensureChunkArray(frame.totalChunks);
      if (!expectedHash) expectedHash = frame.hash;
      tryFinalize();
      return;
    }

    if (frame.type === "D") {
      if (totalChunks == null) {
        ensureChunkArray(frame.totalChunks);
        totalChunks = frame.totalChunks;
      }
      if (frame.totalChunks !== totalChunks) return; // frame from a different transfer, ignore
      if (chunks[frame.index] === null) {
        chunks[frame.index] = frame.bytes;
        receivedCount++;
        markDot(frame.index);
        updateProgressUI();
        tryFinalize();
      }
      return;
    }
  }

  function scanLoop() {
    if (!scanning) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (w && h) {
        hiddenCanvas.width = w;
        hiddenCanvas.height = h;
        hctx.drawImage(video, 0, 0, w, h);
        const imageData = hctx.getImageData(0, 0, w, h);
        const code = jsQR(imageData.data, w, h, { inversionAttempts: "dontInvert" });
        if (code && code.data) {
          handleFrameText(code.data);
        }
      }
    }
    rafId = requestAnimationFrame(scanLoop);
  }

  async function startCamera() {
    if (!window.isSecureContext) {
      showCameraError(
        "Camera is blocked because this page isn't loaded over HTTPS (or localhost). " +
        "If you're testing on your phone via a local IP like http://192.168.x.x, that won't work — " +
        "deploy it (e.g. to Vercel) or use an https tunnel, then open it that way."
      );
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraError("This browser doesn't support camera access (getUserMedia unavailable).");
      return;
    }

    // Check current permission state if the API exists, so we can give a precise
    // message instead of a generic failure when it's already blocked.
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const status = await navigator.permissions.query({ name: "camera" });
        if (status.state === "denied") {
          showCameraError(
            "Camera permission is blocked for this site. Tap the lock/info icon in Chrome's " +
            "address bar → Permissions → Camera → Allow, then reload this page."
          );
          return;
        }
      }
    } catch (e) {
      // permissions API may not support "camera" on some browsers — ignore and try getUserMedia directly
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch (e) {
      handleGetUserMediaError(e);
      return;
    }
    video.srcObject = stream;
    await video.play();
    startCard.style.display = "none";
    scanCard.style.display = "block";
    resetState();
    scanning = true;
    rafId = requestAnimationFrame(scanLoop);
  }

  function handleGetUserMediaError(e) {
    const name = e && e.name;
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      showCameraError(
        "Camera permission was denied. Tap the lock/info icon in Chrome's address bar → Permissions → " +
        "Camera → Allow, then reload this page. If you're using it as an installed app, you may need to " +
        "grant camera access to Chrome itself in your phone's system Settings → Apps → Chrome → Permissions."
      );
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      showCameraError("No camera was found on this device.");
    } else if (name === "NotReadableError" || name === "TrackStartError") {
      showCameraError("Camera is already in use by another app. Close it and try again.");
    } else if (name === "OverconstrainedError") {
      showCameraError("Couldn't satisfy the requested camera settings. Trying a simpler request…");
      retryWithBasicConstraints();
    } else {
      showCameraError(`Camera error: ${name || "unknown"} — ${(e && e.message) || e}`);
    }
  }

  async function retryWithBasicConstraints() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      video.srcObject = stream;
      await video.play();
      startCard.style.display = "none";
      scanCard.style.display = "block";
      resetState();
      scanning = true;
      rafId = requestAnimationFrame(scanLoop);
    } catch (e2) {
      handleGetUserMediaError(e2);
    }
  }

  function showCameraError(msg) {
    startCard.innerHTML = `<div class="status-line err" style="margin-bottom:12px;">${msg}</div><button id="startBtn2" class="primary" style="width:100%;">Try again</button>`;
    document.getElementById("startBtn2").addEventListener("click", startCamera);
    toast("Camera unavailable — see message above");
  }

  function stopCamera() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  }

  startBtn.addEventListener("click", startCamera);

  resetBtn.addEventListener("click", () => {
    resetState();
    if (!scanning && !stream) {
      startCamera();
    } else {
      scanning = true;
      if (!rafId) rafId = requestAnimationFrame(scanLoop);
    }
  });

  window.addEventListener("beforeunload", stopCamera);
})();

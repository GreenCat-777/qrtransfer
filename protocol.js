/* QR Beam transfer protocol
 * Frame types, all pipe-delimited, prefixed with version tag "QB1":
 *   HEADER : QB1|H|<totalChunks>|<chunkSize>|<totalSize>|<sha256hex>|<base64url(name)>
 *   DATA   : QB1|D|<index>|<totalChunks>|<base64(chunkBytes)>
 *   END    : QB1|E|<totalChunks>|<sha256hex>
 *
 * Sender loops HEADER -> D0..Dn-1 -> END -> repeat, forever, until stopped.
 * Receiver accepts frames in any order across any number of loop passes,
 * fills in a chunk table, and reconstructs once every index 0..n-1 is present.
 * Integrity is verified against the sha256 carried in the header/end frames.
 */

const QB_MAGIC = "QB1";
// Kept deliberately small so each QR stays low-density (fewer modules) and
// scans reliably even while cycling rapidly on a handheld camera.
const DEFAULT_CHUNK_SIZE = 220; // raw bytes per data frame, pre-base64

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function utf8ToB64Url(str) {
  const bytes = new TextEncoder().encode(str);
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64UrlToUtf8(b64url) {
  let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  return new TextDecoder().decode(base64ToBytes(b64));
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Split an ArrayBuffer into an array of Uint8Array chunks */
function chunkBytes(bytes, chunkSize) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(bytes.subarray(i, i + chunkSize));
  }
  if (chunks.length === 0) chunks.push(new Uint8Array(0));
  return chunks;
}

function makeHeaderFrame({ totalChunks, chunkSize, totalSize, hash, name }) {
  return [QB_MAGIC, "H", totalChunks, chunkSize, totalSize, hash, utf8ToB64Url(name)].join("|");
}

function makeDataFrame({ index, totalChunks, bytes }) {
  return [QB_MAGIC, "D", index, totalChunks, bytesToBase64(bytes)].join("|");
}

function makeEndFrame({ totalChunks, hash }) {
  return [QB_MAGIC, "E", totalChunks, hash].join("|");
}

/** Parses a scanned frame string. Returns null if not a recognized frame. */
function parseFrame(text) {
  if (!text || !text.startsWith(QB_MAGIC + "|")) return null;
  const parts = text.split("|");
  const type = parts[1];
  try {
    if (type === "H") {
      return {
        type: "H",
        totalChunks: parseInt(parts[2], 10),
        chunkSize: parseInt(parts[3], 10),
        totalSize: parseInt(parts[4], 10),
        hash: parts[5],
        name: b64UrlToUtf8(parts[6] || "")
      };
    }
    if (type === "D") {
      return {
        type: "D",
        index: parseInt(parts[2], 10),
        totalChunks: parseInt(parts[3], 10),
        bytes: base64ToBytes(parts[4] || "")
      };
    }
    if (type === "E") {
      return { type: "E", totalChunks: parseInt(parts[2], 10), hash: parts[3] };
    }
  } catch (e) {
    return null;
  }
  return null;
}

function guessMimeFromName(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  const map = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
    pdf: "application/pdf", txt: "text/plain", json: "application/json", zip: "application/zip",
    mp3: "audio/mpeg", mp4: "video/mp4", mov: "video/quicktime", csv: "text/csv",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  };
  return map[ext] || "application/octet-stream";
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

function toast(msg, ms = 2200) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/* --- tiny IndexedDB helper used by the share-target flow --- */
const QB_DB_NAME = "qb-share-store";
const QB_STORE = "files";

function qbOpenDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(QB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(QB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function qbGetSharedFile() {
  const db = await qbOpenDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QB_STORE, "readwrite");
    const store = tx.objectStore(QB_STORE);
    const getReq = store.get("shared");
    getReq.onsuccess = () => {
      const val = getReq.result;
      store.delete("shared");
      resolve(val || null);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

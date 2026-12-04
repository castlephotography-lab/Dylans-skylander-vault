const DB_NAME = "dylans-skylander-vault-photos-v1";
const STORE = "thumbs";
const MAX_UPLOAD = 24 * 1024 * 1024;
let dbPromise;

function photoDb() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("Photo storage is unavailable in this browser.")); return; }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); dbPromise = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => { dbPromise = undefined; throw error; });
  return dbPromise;
}

async function photoOp(mode, operation) {
  const db = await photoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = operation(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || new Error("Photo storage was interrupted."));
    tx.onerror = () => reject(tx.error || request.error);
  });
}

export const photoKeys = () => photoOp("readonly", (s) => s.getAllKeys());
export const getPhoto = (id) => photoOp("readonly", (s) => s.get(id));
export const removePhoto = (id) => photoOp("readwrite", (s) => s.delete(id));

export async function savePhoto(id, file) {
  if (!file || file.size > MAX_UPLOAD) throw new Error("Choose a photo under 24 MB.");
  if (file.type === "image/svg+xml" || (file.type && !file.type.startsWith("image/"))) {
    throw new Error("Choose a JPEG, PNG, WebP, or another camera photo.");
  }
  const url = URL.createObjectURL(file);
  let image;
  try {
    image = new Image();
    image.src = url;
    await image.decode();
  } catch {
    throw new Error("This photo format can’t be opened here. Try JPEG, PNG, or WebP.");
  } finally { URL.revokeObjectURL(url); }
  const scale = Math.min(1, 560 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Photo resizing is unavailable in this browser.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const thumbnail = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!thumbnail) throw new Error("The photo could not be resized.");
  await photoOp("readwrite", (s) => s.put(thumbnail, id));
  return thumbnail;
}

let audio;
export function playChime() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) return;
  try {
    audio ||= new Audio();
    if (audio.state === "suspended") audio.resume().catch(() => {});
    const t = audio.currentTime;
    // An original, short three-note chime. No soundtrack, recording, or network call.
    [523.25, 783.99, 1046.50].forEach((frequency, i) => {
      const start = t + i * 0.044;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.001, start);
      volume.gain.exponentialRampToValueAtTime(0.075 - i * 0.012, start + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      tone.connect(volume).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.23);
    });
  } catch { /* Collection changes do not depend on audio. */ }
}

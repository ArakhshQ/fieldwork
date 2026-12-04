// Profile photos: shrink whatever the student picks to a 256 × 256 square JPEG on this device,
// so only a small image is stored and synced. Nothing is uploaded until the profile saves.
import { PHOTO_MAX } from './store.js';

const SIZE = 256;

export async function squarePhoto(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose an image file (JPG, PNG, HEIC or WebP).');
  if (file.size > 25 * 1024 * 1024) throw new Error('That image is over 25 MB. Choose a smaller one.');
  let img;
  try {
    img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    img = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const el = new Image();
      el.onload = () => (URL.revokeObjectURL(url), resolve(el));
      el.onerror = () => (URL.revokeObjectURL(url), reject(new Error('That image couldn’t be opened. Try a JPG or PNG.')));
      el.src = url;
    });
  }
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  // Centre crop to a square.
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIZE, SIZE);
  img.close?.();
  for (const q of [0.86, 0.75, 0.6, 0.45]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= PHOTO_MAX) return url;
  }
  throw new Error('That image couldn’t be made small enough. Try another one.');
}

/** Show the photo (or the initial) inside an avatar element. */
export function paintAvatar(node, { photo, initial }) {
  const img = node.querySelector('img');
  if (photo) {
    const el = img || document.createElement('img');
    el.alt = '';
    el.decoding = 'async';
    if (el.src !== photo) el.src = photo;
    if (!img) node.replaceChildren(el);
    node.classList.add('has-photo');
  } else {
    node.classList.remove('has-photo');
    node.textContent = initial;
  }
}

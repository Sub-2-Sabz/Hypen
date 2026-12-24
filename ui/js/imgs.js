// Small image helpers: shrink a photo before it is stored or sent to an AI model.
/** Read an image file and return a JPEG data URL no larger than `max` pixels on the long side. */
export async function fileToDataUrl(file, max = 1024, quality = 0.82) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Choose an image file.');
  const src = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That image could not be read.')); i.src = src; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally { URL.revokeObjectURL(src); }
}

/** Remote photos cannot be read into a canvas (no CORS), so the AI is sent only uploaded photos as data URLs. */
export const isData = (u) => typeof u === 'string' && u.startsWith('data:image/');

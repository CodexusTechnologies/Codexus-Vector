// Platform bridge: one API for saving and opening files on every device.
// Browser and Electron use the File System Access API or downloads,
// Android and iOS use Capacitor Filesystem plus the share sheet,
// HarmonyOS uses the codexusHarmony bridge registered by the ArkTS shell.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const platform = {
  get name() {
    if (window.codexusDesktop) return 'desktop';
    if (window.codexusHarmony) return 'harmonyos';
    if (Capacitor.isNativePlatform()) return Capacitor.getPlatform();
    return 'web';
  },
  get isMac() { return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent); },
  get isTouch() { return matchMedia('(pointer: coarse)').matches; }
};

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

const PICKER_TYPES = {
  'application/json': { description: 'Codexus Vector document', accept: { 'application/json': ['.cxv'] } },
  'image/svg+xml': { description: 'SVG image', accept: { 'image/svg+xml': ['.svg'] } },
  'image/png': { description: 'PNG image', accept: { 'image/png': ['.png'] } },
  'image/jpeg': { description: 'JPEG image', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } },
  'application/pdf': { description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } },
  'image/webp': { description: 'WebP image', accept: { 'image/webp': ['.webp'] } },
  'application/zip': { description: 'Zip archive', accept: { 'application/zip': ['.zip'] } }
};

// Returns a file handle (when the platform supports it) so later saves can overwrite.
export async function saveFile(name, data, mime, { handle = null, forcePicker = false } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });

  if (Capacitor.isNativePlatform()) {
    const b64 = await blobToBase64(blob);
    let res;
    try {
      res = await Filesystem.writeFile({ path: `Codexus Vector/${name}`, data: b64, directory: Directory.Documents, recursive: true });
    } catch {
      res = await Filesystem.writeFile({ path: name, data: b64, directory: Directory.Cache, recursive: true });
    }
    try { await Share.share({ title: name, url: res.uri, dialogTitle: 'Save or share' }); } catch { /* user closed the sheet */ }
    return { saved: true, handle: null, where: 'Documents' };
  }

  if (window.codexusHarmony && window.codexusHarmony.saveFile) {
    const b64 = await blobToBase64(blob);
    const ok = await window.codexusHarmony.saveFile(name, b64);
    return { saved: ok !== false, handle: null };
  }

  if (window.showSaveFilePicker) {
    try {
      let h = handle;
      if (!h || forcePicker) {
        h = await window.showSaveFilePicker({ suggestedName: name, types: PICKER_TYPES[mime] ? [PICKER_TYPES[mime]] : undefined });
      }
      const w = await h.createWritable();
      await w.write(blob);
      await w.close();
      return { saved: true, handle: h };
    } catch (err) {
      if (err && err.name === 'AbortError') return { saved: false };
      // Fall through to a classic download when the picker is unavailable.
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { saved: true, handle: null };
}

export function pickFile(accept, { multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(multiple ? [...input.files] : input.files[0] || null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

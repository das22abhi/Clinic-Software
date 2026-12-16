import type { DocumentTemplateType } from '../types/clinic';

export type TemplateAssetSlot =
  | 'prescription-background'
  | 'prescription-logo'
  | 'bill-background'
  | 'bill-logo';

export interface TemplateAssetBundle {
  backgroundDataUrl: string | null;
  logoDataUrl: string | null;
}

const DB_NAME = 'clinic_script_studio_template_assets';
const STORE_NAME = 'assets';
const DB_VERSION = 1;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const SAFE_DATA_URL_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function isSafeRasterDataUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && SAFE_DATA_URL_PATTERN.test(url);
}

export function getJsPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/jpeg')) return 'JPEG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'PNG';
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local asset storage.'));
  });
}

export async function saveTemplateAsset(slot: TemplateAssetSlot, dataUrl: string): Promise<void> {
  if (!isSafeRasterDataUrl(dataUrl)) {
    throw new Error('Only PNG, JPG, and WebP images are supported for uploaded templates.');
  }
  const db = await openAssetDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(dataUrl, slot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save template image.'));
  });
}

export async function loadTemplateAsset(slot: TemplateAssetSlot): Promise<string | null> {
  try {
    const db = await openAssetDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(slot);
      req.onsuccess = () => {
        const val = req.result;
        resolve(isSafeRasterDataUrl(val) ? val : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteTemplateAsset(slot: TemplateAssetSlot): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function loadTemplateAssetBundle(
  type: DocumentTemplateType,
): Promise<TemplateAssetBundle> {
  const [backgroundDataUrl, logoDataUrl] = await Promise.all([
    loadTemplateAsset(`${type}-background`),
    loadTemplateAsset(`${type}-logo`),
  ]);
  return { backgroundDataUrl, logoDataUrl };
}

/**
 * Validates and converts an uploaded raster image file (PNG, JPG, WebP up to 5MB)
 * into a safe base64 data URL.
 */
export function readUploadedTemplateImage(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return Promise.reject(
      new Error('Unsupported file type. Please upload a PNG, JPG, or WebP image.'),
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return Promise.reject(
      new Error('Image exceeds 5 MB limit. Please upload a smaller letterhead or logo image.'),
    );
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!isSafeRasterDataUrl(result)) {
        reject(new Error('Invalid image encoding. Please choose a valid PNG, JPG, or WebP file.'));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Unable to read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

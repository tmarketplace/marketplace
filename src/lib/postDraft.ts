// Post-draft persistence — Tony's resume rule (29 Dec): an INCOMPLETE
// post survives a refresh or a closed tab (fields AND photos), while a
// published post clears its draft the moment it succeeds. localStorage
// can't hold File objects, so everything lives in IndexedDB. Every
// call fails soft (private mode, old browser) — the wizard simply
// works without resume when storage is unavailable.

export type PostDraftScalars = {
  savedAt: number;
  step: number;
  title: string;
  price: string;
  category: string;
  /** RUN-25 — absent on drafts saved before it (read with ?? ""). */
  subcategory: string;
  /** RUN-31 — level-3 pick (Boys/Girls…); absent on older drafts. */
  subsubcategory: string;
  /** RUN-24 — absent on old drafts (read as the "negotiable" default). */
  priceType: "negotiable" | "fixed";
  state: string;
  city: string;
  cityOther: boolean;
  condition: string;
  dealType: "sale" | "swap";
  propertyType: string;
  purpose: "" | "sale" | "rent";
  bedrooms: string;
  description: string;
  phone: string;
  promo: "free" | "feature";
  promoDays: number;
  attrValues: Record<string, string>;
};

export type PostDraftPhoto = {
  id: string;
  hash: string;
  file: File;
};

export type PostDraft = {
  scalars: PostDraftScalars;
  photos: PostDraftPhoto[];
};

const DB_NAME = "tonlists-draft";
const STORE = "kv";
const KEY_SCALARS = "post.scalars";
const KEY_PHOTOS = "post.photos";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // drafts expire after a week

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable."));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed."));
    req.onblocked = () => reject(new Error("IndexedDB blocked."));
  });
}

async function put(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function get<T>(key: string): Promise<T | null> {
  const db = await openDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function del(key: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Reads the draft; missing or older than a week → null (and cleared). */
export async function readPostDraft(): Promise<PostDraft | null> {
  try {
    const scalars = await get<PostDraftScalars>(KEY_SCALARS);
    if (!scalars) return null;
    if (Date.now() - scalars.savedAt > MAX_AGE_MS) {
      await clearPostDraft();
      return null;
    }
    const photos = (await get<PostDraftPhoto[]>(KEY_PHOTOS)) ?? [];
    return { scalars, photos };
  } catch {
    return null;
  }
}

/** Debounced by the caller — written on every edit of the form. */
export async function writePostScalars(
  scalars: Omit<PostDraftScalars, "savedAt">,
): Promise<void> {
  try {
    await put(KEY_SCALARS, { ...scalars, savedAt: Date.now() });
  } catch {
    /* storage unavailable — resume simply won't be offered */
  }
}

/** Written only when the photo set changes (never on typing). */
export async function writePostPhotos(photos: PostDraftPhoto[]): Promise<void> {
  try {
    if (photos.length === 0) await del(KEY_PHOTOS);
    else await put(KEY_PHOTOS, photos);
  } catch {
    /* ignore */
  }
}

/** Called on a successful publish (and by "Start over"). */
export async function clearPostDraft(): Promise<void> {
  try {
    await del(KEY_SCALARS);
    await del(KEY_PHOTOS);
  } catch {
    /* ignore */
  }
}

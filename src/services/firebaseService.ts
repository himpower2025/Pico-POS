import { initializeApp } from 'firebase/app';
import { 
  Firestore,
  initializeFirestore, 
  getFirestore,
  persistentLocalCache, 
  persistentMultipleTabManager,
  collection, 
  doc, 
  getDocFromCache,
  getDocFromServer,
  getDocs, 
  getDocsFromCache,
  getDocsFromServer,
  setDoc, 
  updateDoc,
  deleteDoc,
  increment, 
  writeBatch,
  QueryDocumentSnapshot
} from 'firebase/firestore';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect, 
  getRedirectResult, 
  signOut,
  deleteUser,
  reauthenticateWithPopup,
  User
} from 'firebase/auth';
import { MenuItem, Order, StoreProfile } from '../types';

// Firebase configuration with environment variable support and default fallbacks for AI Studio/local development
const firebaseConfig = {
  projectId: (import.meta as any).env.VITE_FIREBASE_PROJECT_ID || "himpower-2b10b",
  appId: (import.meta as any).env.VITE_FIREBASE_APP_ID || "1:877849012676:web:d841108fa16ad8d2cadc91",
  apiKey: (import.meta as any).env.VITE_FIREBASE_API_KEY || "AIzaSyBoZYams0NPnz4PQwmo65lZjECskbYdUpw",
  authDomain: (import.meta as any).env.VITE_FIREBASE_AUTH_DOMAIN || "himpower-2b10b.firebaseapp.com",
  firestoreDatabaseId: (import.meta as any).env.VITE_FIREBASE_DATABASE_ID || "ai-studio-picoposbyhimpowe-63fcd72d-cd61-44bb-8ac6-eb9312bd69a4",
  storageBucket: (import.meta as any).env.VITE_FIREBASE_STORAGE_BUCKET || "himpower-2b10b.firebasestorage.app",
  messagingSenderId: (import.meta as any).env.VITE_FIREBASE_MESSAGING_SENDER_ID || "877849012676",
  measurementId: (import.meta as any).env.VITE_FIREBASE_MEASUREMENT_ID || "",
};

// Initialize Firebase with persistent local offline cache & automatic long-polling fallback for desktop/VPN networks
const app = initializeApp(firebaseConfig);
let firestoreDb: Firestore;
try {
  firestoreDb = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  }, firebaseConfig.firestoreDatabaseId);
} catch (initErr) {
  console.warn('[Firebase] Falling back to default Firestore initialization:', initErr);
  firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = firestoreDb;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const isPermissionDeniedError = (err: unknown): boolean => {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as any)?.code || '';
  return code === 'permission-denied' || msg.includes('Missing or insufficient permissions');
};

// Legacy auto-seeded mock menu signatures to clean out if untouched by the user
const LEGACY_MOCK_SIGNATURES: Record<string, { name: string; price: number; cost: number }> = {
  '1': { name: 'Americano', price: 3.50, cost: 0.80 },
  '2': { name: 'Cafe Latte', price: 4.50, cost: 1.20 },
  '3': { name: 'Cappuccino', price: 4.50, cost: 1.20 },
  '4': { name: 'Vanilla Latte', price: 5.00, cost: 1.50 },
  '5': { name: 'Lemonade', price: 4.00, cost: 0.50 },
  '6': { name: 'Mint Mojito', price: 5.50, cost: 1.00 },
  '7': { name: 'Chocolate Cake', price: 6.50, cost: 2.00 },
  '8': { name: 'Cheese Cake', price: 7.00, cost: 2.50 },
  '9': { name: 'Club Sandwich', price: 12.00, cost: 4.00 },
};

const isUntouchedLegacyMockItem = (item: MenuItem): boolean => {
  const sig = LEGACY_MOCK_SIGNATURES[item.id];
  if (!sig) return false;
  return item.name === sig.name && item.price === sig.price && item.cost === sig.cost;
};

// Helper to prevent server-first reads from stalling indefinitely on slow/offline networks
const withServerTimeout = <T,>(promise: Promise<T>, ms = 3500): Promise<T> => {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SERVER_READ_TIMEOUT')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
};

// ES2020-compatible Promise.any replacement
const firstFulfilled = <T,>(promises: Promise<T>[]): Promise<T> => {
  return new Promise<T>((resolve, reject) => {
    let remaining = promises.length;
    if (remaining === 0) {
      reject(new Error('No promises provided'));
      return;
    }
    let firstError: unknown = null;
    promises.forEach((p) => {
      p.then(resolve).catch((err) => {
        if (firstError === null) firstError = err;
        remaining -= 1;
        if (remaining === 0) {
          reject(firstError);
        }
      });
    });
  });
};

// Parse Firestore REST v1 typed field values into plain JS values
const parseFirestoreRestValue = (val: any): any => {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map(parseFirestoreRestValue) : [];
  }
  if ('mapValue' in val) {
    return parseFirestoreRestFields(val.mapValue?.fields);
  }
  return undefined;
};

const parseFirestoreRestFields = (fields?: Record<string, any>): Record<string, any> => {
  const result: Record<string, any> = {};
  if (!fields || typeof fields !== 'object') return result;
  for (const [key, rawVal] of Object.entries(fields)) {
    const parsed = parseFirestoreRestValue(rawVal);
    if (parsed !== undefined) {
      result[key] = parsed;
    }
  }
  return result;
};

const getRestHeaders = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = {};
  try {
    if (auth.currentUser) {
      const token = await withServerTimeout(auth.currentUser.getIdToken(), 1500);
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
  } catch {}
  return headers;
};

// Direct HTTPS REST read fallback (bypasses WebChannel & IndexedDB locks completely)
const fetchFirestoreRestDoc = async (
  docPath: string,
  timeoutMs = 4000
): Promise<{ exists: boolean; data: Record<string, any> | null }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/${docPath}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const headers = await getRestHeaders();
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (res.status === 404) {
      return { exists: false, data: null };
    }
    if (!res.ok) {
      throw new Error(`Firestore REST HTTP ${res.status}`);
    }
    const json = await res.json();
    return {
      exists: true,
      data: parseFirestoreRestFields(json.fields)
    };
  } finally {
    clearTimeout(timer);
  }
};

const fetchFirestoreRestCollection = async (
  collectionPath: string,
  timeoutMs = 4500
): Promise<Array<{ id: string; data: Record<string, any> }>> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = await getRestHeaders();
    const docs: Array<{ id: string; data: Record<string, any> }> = [];
    let pageToken = '';

    do {
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/${collectionPath}?pageSize=300&key=${encodeURIComponent(firebaseConfig.apiKey)}${tokenParam}`;
      const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
      if (res.status === 404) {
        return [];
      }
      if (!res.ok) {
        throw new Error(`Firestore REST HTTP ${res.status}`);
      }
      const json = await res.json();
      if (Array.isArray(json.documents)) {
        for (const docObj of json.documents) {
          const nameParts = typeof docObj.name === 'string' ? docObj.name.split('/') : [];
          const id = nameParts[nameParts.length - 1] || '';
          if (id) {
            docs.push({ id, data: parseFirestoreRestFields(docObj.fields) });
          }
        }
      }
      pageToken = json.nextPageToken || '';
    } while (pageToken);

    return docs;
  } finally {
    clearTimeout(timer);
  }
};

// Startup Firestore connectivity validation
async function testConnection() {
  try {
    await withServerTimeout(getDocFromServer(doc(db, 'test', 'connection')), 3000);
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

export const emailToStoreId = (email: string): string => {
  const cleaned = email.replace(/[^a-z0-9]/gi, '_').toLowerCase();
  return cleaned.slice(0, 120) || 'default_store';
};

// A unique ID or store slug to partition store data consistently across devices
export const getStoreSlug = (profile: StoreProfile) => {
  if (profile.storeId) return profile.storeId;
  return profile.name.replace(/[^a-z0-9]/gi, '_').toLowerCase().slice(0, 120) || 'default_store';
};

export const signInWithGooglePopup = async (): Promise<User> => {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
};

export const signInWithGoogleRedirect = async (): Promise<void> => {
  await signInWithRedirect(auth, googleProvider);
};

export const checkGoogleRedirectResult = async (): Promise<User | null> => {
  try {
    const result = await getRedirectResult(auth);
    return result?.user || null;
  } catch (err) {
    console.warn('[Firebase Auth] Redirect result error:', err);
    return null;
  }
};

export const logoutFirebaseUser = async (): Promise<void> => {
  try {
    await signOut(auth);
  } catch (err) {
    console.warn('[Firebase Auth] Sign out warning:', err);
  }
};

/**
 * Permanently deletes the current user's store data in Firestore, local cache, and Firebase Auth account.
 */
export const deleteMyAccount = async (profileOrEmail?: StoreProfile | string): Promise<void> => {
  const currentUser = auth.currentUser;
  let storeSlug: string | null = null;

  if (typeof profileOrEmail === 'string' && profileOrEmail.trim()) {
    storeSlug = emailToStoreId(profileOrEmail);
  } else if (profileOrEmail && typeof profileOrEmail === 'object') {
    storeSlug = getStoreSlug(profileOrEmail);
  } else if (currentUser?.email) {
    storeSlug = emailToStoreId(currentUser.email);
  } else {
    try {
      const activeRaw = localStorage.getItem('pico_active_store_profile');
      if (activeRaw) {
        const parsed = JSON.parse(activeRaw) as StoreProfile;
        storeSlug = getStoreSlug(parsed);
      }
    } catch {}
  }

  if (storeSlug) {
    const subCollections = ['menu', 'orders', 'daily_summaries', 'layout', 'metadata'];
    for (const subCol of subCollections) {
      try {
        const snap = await getDocs(collection(db, `stores/${storeSlug}/${subCol}`));
        if (!snap.empty) {
          const batch = writeBatch(db);
          snap.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      } catch (err) {
        console.warn(`[Account Deletion] Failed clearing ${subCol}:`, err);
      }
    }
    try {
      await deleteDoc(doc(db, 'stores', storeSlug));
    } catch {}

    try {
      localStorage.removeItem('pico_active_store_profile');
      localStorage.removeItem(`pico_store_profile_${storeSlug}`);
      localStorage.removeItem(`pico_menu_cache_${storeSlug}`);
      localStorage.removeItem(`pico_menu_version_${storeSlug}`);
      localStorage.removeItem(`pico_tables_cache_${storeSlug}`);
      localStorage.removeItem(`pico_operating_expenses_${storeSlug}`);
    } catch {}
  } else {
    try {
      localStorage.removeItem('pico_active_store_profile');
    } catch {}
  }

  if (currentUser) {
    try {
      await deleteUser(currentUser);
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        await reauthenticateWithPopup(currentUser, googleProvider);
        await deleteUser(currentUser);
      } else {
        throw err;
      }
    }
  }
};

/**
 * STRATEGY 1: Cache-First Product Menu Loading (Source: Cache Strategy)
 * Checks server metadata version first (falling back to cache if offline).
 * Never seeds unwanted mock menu items; only returns items the user actually saved.
 */
export const syncMenuWithCache = async (
  profile: StoreProfile,
  _initialMenu: MenuItem[] = []
): Promise<MenuItem[]> => {
  const storeSlug = getStoreSlug(profile);
  const metaDocRef = doc(db, `stores/${storeSlug}/metadata`, 'menu_version');
  const menuColRef = collection(db, `stores/${storeSlug}/menu`);

  const localCacheKey = `pico_menu_cache_${storeSlug}`;
  const localVerKey = `pico_menu_version_${storeSlug}`;

  // 1. Get cached menu & version from localStorage
  let cachedMenu: MenuItem[] = [];
  let hasLocalCache = false;
  const cachedMenuRaw = localStorage.getItem(localCacheKey);
  if (cachedMenuRaw !== null) {
    try {
      const parsed = JSON.parse(cachedMenuRaw);
      if (Array.isArray(parsed)) {
        cachedMenu = parsed.filter(item => !isUntouchedLegacyMockItem(item));
        hasLocalCache = true;
      }
    } catch (e) {
      cachedMenu = [];
    }
  }
  const cachedVersion = localStorage.getItem(localVerKey) || '';

  try {
    // 2. Fetch server metadata timestamp from server (SDK or REST fallback) so cross-device edits are seen immediately
    let metaExists = false;
    let serverVersion = '';
    try {
      const metaResult = await firstFulfilled([
        withServerTimeout(getDocFromServer(metaDocRef), 3500).then((snap) => ({
          exists: snap.exists(),
          lastUpdated: snap.exists() ? (snap.data().lastUpdated || '') : ''
        })),
        fetchFirestoreRestDoc(`stores/${storeSlug}/metadata/menu_version`, 3500).then((res) => ({
          exists: res.exists,
          lastUpdated: res.exists && res.data ? (res.data.lastUpdated || '') : ''
        }))
      ]);
      metaExists = metaResult.exists;
      serverVersion = metaResult.lastUpdated;
    } catch {
      const cacheMeta = await withServerTimeout(getDocFromCache(metaDocRef), 1500);
      metaExists = cacheMeta.exists();
      serverVersion = cacheMeta.exists() ? (cacheMeta.data().lastUpdated || '') : '';
    }

    if (metaExists) {
      // If version matches and we have a valid cache (even if empty), return it
      if (cachedVersion && cachedVersion === serverVersion && hasLocalCache) {
        console.log('[Firebase Cache] Menu is up to date. Loading from local storage.');
        return cachedMenu;
      }

      // Version mismatch or cold device: fetch full menu from server (SDK or REST fallback)
      console.log('[Firebase Cache] Fetching menu from Firestore server...');
      let rawDocs: Array<{ id: string; data: Record<string, any> }> = [];
      try {
        rawDocs = await firstFulfilled([
          withServerTimeout(getDocsFromServer(menuColRef), 4500).then((snap) => {
            const items: Array<{ id: string; data: Record<string, any> }> = [];
            snap.forEach((docSnap: QueryDocumentSnapshot) => {
              items.push({ id: docSnap.id, data: docSnap.data() });
            });
            return items;
          }),
          fetchFirestoreRestCollection(`stores/${storeSlug}/menu`, 4500)
        ]);
      } catch {
        const cacheSnap = await withServerTimeout(getDocsFromCache(menuColRef), 1500);
        cacheSnap.forEach((docSnap: QueryDocumentSnapshot) => {
          rawDocs.push({ id: docSnap.id, data: docSnap.data() });
        });
      }

      const serverMenu: MenuItem[] = [];
      const untouchedMockIds: string[] = [];

      rawDocs.forEach((entry) => {
        const item = { id: entry.id, ...entry.data } as MenuItem;
        if (isUntouchedLegacyMockItem(item)) {
          untouchedMockIds.push(entry.id);
        } else {
          serverMenu.push(item);
        }
      });

      // Clean out any untouched legacy mock docs from Firestore in the background
      if (untouchedMockIds.length > 0) {
        const batch = writeBatch(db);
        untouchedMockIds.forEach(mockId => {
          batch.delete(doc(db, `stores/${storeSlug}/menu`, mockId));
        });
        const cleanedVer = new Date().toISOString();
        batch.set(metaDocRef, { lastUpdated: cleanedVer }, { merge: true });
        batch.commit().catch(err => console.warn('[Firebase Cleanup] Deferred mock menu cleanup:', err));
        localStorage.setItem(localCacheKey, JSON.stringify(serverMenu));
        localStorage.setItem(localVerKey, cleanedVer);
        return serverMenu;
      }

      localStorage.setItem(localCacheKey, JSON.stringify(serverMenu));
      localStorage.setItem(localVerKey, serverVersion);
      return serverMenu;
    } else {
      // First-time setup: initialize empty menu version without seeding fake mock items
      const nowStr = new Date().toISOString();
      setDoc(metaDocRef, { lastUpdated: nowStr }).catch(() => {});
      localStorage.setItem(localCacheKey, JSON.stringify([]));
      localStorage.setItem(localVerKey, nowStr);
      return [];
    }
  } catch (err) {
    console.warn('[Firebase Cache] Error syncing menu, falling back to local storage:', err);
  }

  return cachedMenu;
};

/**
 * Triggers a menu modification on the server and increments menu version
 */
export const updateServerMenuItem = async (profile: StoreProfile, item: MenuItem) => {
  const storeSlug = getStoreSlug(profile);
  const itemRef = doc(db, `stores/${storeSlug}/menu`, item.id);
  const metaDocRef = doc(db, `stores/${storeSlug}/metadata`, 'menu_version');
  const nowStr = new Date().toISOString();

  // Always update local storage cache immediately so edits persist even if offline
  const localCacheKey = `pico_menu_cache_${storeSlug}`;
  const localVerKey = `pico_menu_version_${storeSlug}`;
  try {
    const cachedMenuRaw = localStorage.getItem(localCacheKey);
    const cachedMenu = cachedMenuRaw ? (JSON.parse(cachedMenuRaw) as MenuItem[]) : [];
    const updated = cachedMenu.map(m => m.id === item.id ? item : m);
    if (!updated.some(m => m.id === item.id)) updated.push(item);
    localStorage.setItem(localCacheKey, JSON.stringify(updated));
    localStorage.setItem(localVerKey, nowStr);
  } catch (e) {
    // Ignored
  }

  await setDoc(itemRef, item);
  await setDoc(metaDocRef, { lastUpdated: nowStr }, { merge: true });
};

/**
 * Deletes a menu item on the server and increments version
 */
export const deleteServerMenuItem = async (profile: StoreProfile, itemId: string) => {
  const storeSlug = getStoreSlug(profile);
  const itemRef = doc(db, `stores/${storeSlug}/menu`, itemId);
  const metaDocRef = doc(db, `stores/${storeSlug}/metadata`, 'menu_version');
  const nowStr = new Date().toISOString();

  // Always update local storage cache immediately
  const localCacheKey = `pico_menu_cache_${storeSlug}`;
  const localVerKey = `pico_menu_version_${storeSlug}`;
  try {
    const cachedMenuRaw = localStorage.getItem(localCacheKey);
    const cachedMenu = cachedMenuRaw ? (JSON.parse(cachedMenuRaw) as MenuItem[]) : [];
    const updated = cachedMenu.filter(m => m.id !== itemId);
    localStorage.setItem(localCacheKey, JSON.stringify(updated));
    localStorage.setItem(localVerKey, nowStr);
  } catch (e) {
    // Ignored
  }

  await deleteDoc(itemRef);
  await setDoc(metaDocRef, { lastUpdated: nowStr }, { merge: true });
};


/**
 * STRATEGY 3: Real-time Transaction Sales Aggregation (Aggregation Document Design)
 */
export const placeFirebaseOrder = async (
  profile: StoreProfile, 
  order: Order,
  menu: MenuItem[]
) => {
  const storeSlug = getStoreSlug(profile);
  const dateStr = new Date(order.timestamp).toISOString().split('T')[0]; // YYYY-MM-DD
  
  const orderRef = doc(db, `stores/${storeSlug}/orders`, order.id);
  const dailySummaryRef = doc(db, `stores/${storeSlug}/daily_summaries`, dateStr);

  // Calculate Net Profit = Revenue - Total Ingredient Cost
  let totalCost = 0;
  order.items.forEach(item => {
    const menuItem = menu.find(m => m.id === item.id);
    const itemCost = menuItem ? menuItem.cost : 0;
    totalCost += itemCost * item.quantity;
  });
  const profit = order.total - totalCost;

  // Save the complete detailed order receipt
  await setDoc(orderRef, {
    ...order,
    timestamp: order.timestamp.toISOString ? order.timestamp.toISOString() : new Date(order.timestamp).toISOString()
  });

  // Increment summary metrics atomically ONLY if order is completed (paid)
  if (order.status === 'completed') {
    await setDoc(dailySummaryRef, {
      date: dateStr,
      revenue: increment(order.total),
      profit: increment(profit),
      orderCount: increment(1)
    }, { merge: true });
    console.log(`[Firebase Aggregation] Order ${order.id} saved. Atomic summary updated for ${dateStr}.`);
  } else {
    console.log(`[Firebase Aggregation] Kitchen ticket ${order.id} (${order.status}) saved. Summary metrics not modified.`);
  }
};

/**
 * Update an order's status securely on the server
 */
export const updateServerOrderStatus = async (profile: StoreProfile, orderId: string, status: string) => {
  const storeSlug = getStoreSlug(profile);
  const orderRef = doc(db, `stores/${storeSlug}/orders`, orderId);
  await updateDoc(orderRef, { status });
};

/**
 * Handle Order Refunds
 * Refunded order values are deducted from the daily summary automatically
 */
export const refundFirebaseOrder = async (
  profile: StoreProfile,
  order: Order,
  menu: MenuItem[]
) => {
  const storeSlug = getStoreSlug(profile);
  const dateStr = new Date(order.timestamp).toISOString().split('T')[0];
  
  const orderRef = doc(db, `stores/${storeSlug}/orders`, order.id);
  const dailySummaryRef = doc(db, `stores/${storeSlug}/daily_summaries`, dateStr);

  // Calculate ingredient cost
  let totalCost = 0;
  order.items.forEach(item => {
    const menuItem = menu.find(m => m.id === item.id);
    const itemCost = menuItem ? menuItem.cost : 0;
    totalCost += itemCost * item.quantity;
  });
  const profit = order.total - totalCost;

  // Update order status to refunded
  await updateDoc(orderRef, { status: 'refunded' });

  // Decrement aggregated revenue and profit atomically
  await setDoc(dailySummaryRef, {
    revenue: increment(-order.total),
    profit: increment(-profit),
    orderCount: increment(-1)
  }, { merge: true });

  console.log(`[Firebase Aggregation] Order ${order.id} refunded. Atomic summary decremented for ${dateStr}.`);
};

/**
 * Fetch Aggregated Sales Summaries (Fast 1-read operation for stats)
 */
export const getSalesSummaries = async (profile: StoreProfile): Promise<any[]> => {
  const storeSlug = getStoreSlug(profile);
  const summariesColRef = collection(db, `stores/${storeSlug}/daily_summaries`);
  
  try {
    const querySnap = await getDocs(summariesColRef);
    const summaries: any[] = [];
    querySnap.forEach((docSnap: QueryDocumentSnapshot) => {
      summaries.push({ id: docSnap.id, ...docSnap.data() });
    });
    return summaries;
  } catch (err) {
    console.error('[Firebase] Failed to fetch sales summaries:', err);
    return [];
  }
};

/**
 * Fetch detailed orders (for transaction list)
 */
export const getDetailedOrders = async (profile: StoreProfile): Promise<Order[]> => {
  const storeSlug = getStoreSlug(profile);
  const ordersColRef = collection(db, `stores/${storeSlug}/orders`);
  
  try {
    let rawDocs: Array<{ id: string; data: Record<string, any> }> = [];
    try {
      rawDocs = await firstFulfilled([
        withServerTimeout(getDocsFromServer(ordersColRef), 4500).then((snap) => {
          const items: Array<{ id: string; data: Record<string, any> }> = [];
          snap.forEach((docSnap: QueryDocumentSnapshot) => {
            items.push({ id: docSnap.id, data: docSnap.data() });
          });
          return items;
        }),
        fetchFirestoreRestCollection(`stores/${storeSlug}/orders`, 4500)
      ]);
    } catch {
      const cacheSnap = await withServerTimeout(getDocsFromCache(ordersColRef), 1500);
      cacheSnap.forEach((docSnap: QueryDocumentSnapshot) => {
        rawDocs.push({ id: docSnap.id, data: docSnap.data() });
      });
    }

    const orders: Order[] = rawDocs.map((entry) => ({
      ...entry.data,
      id: entry.id,
      timestamp: new Date(entry.data.timestamp)
    } as Order));

    // Sort by newest first
    return orders.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  } catch (err) {
    console.error('[Firebase] Failed to fetch detailed orders:', err);
    return [];
  }
};

const LEGACY_DEFAULT_TABLES = [
  { id: 1, label: 'T-1', x: 15, y: 15 },
  { id: 2, label: 'T-2', x: 55, y: 15 },
  { id: 3, label: 'VIP-1', x: 15, y: 55 },
  { id: 4, label: 'Patio', x: 55, y: 55 },
];

const isUntouchedLegacyDefaultTables = (candidate: any[]): boolean => {
  if (!Array.isArray(candidate) || candidate.length !== LEGACY_DEFAULT_TABLES.length) {
    return false;
  }
  return LEGACY_DEFAULT_TABLES.every((def, idx) => {
    const t = candidate[idx];
    return (
      t &&
      t.id === def.id &&
      t.label === def.label &&
      t.x === def.x &&
      t.y === def.y &&
      (t.status === 'empty' || !t.status) &&
      !t.currentOrderId
    );
  });
};

/**
 * Synchronize tables status securely with localStorage backup.
 * Automatically removes untouched legacy pre-seeded tables and keeps new stores clean ([]).
 */
export const syncTablesWithFirebase = async (profile: StoreProfile, _tables: any[] = []): Promise<any[]> => {
  const storeSlug = getStoreSlug(profile);
  const tablesDocRef = doc(db, `stores/${storeSlug}/layout`, 'tables');
  const localTablesKey = `pico_tables_cache_${storeSlug}`;

  let cachedTables: any[] | null = null;
  try {
    const raw = localStorage.getItem(localTablesKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedTables = isUntouchedLegacyDefaultTables(parsed) ? [] : parsed;
      }
    }
  } catch {}

  try {
    let docResult: { exists: boolean; tables: any[] | null };
    try {
      docResult = await firstFulfilled([
        withServerTimeout(getDocFromServer(tablesDocRef), 3500).then((snap) => ({
          exists: snap.exists(),
          tables: snap.exists() ? (snap.data().tables || null) : null
        })),
        fetchFirestoreRestDoc(`stores/${storeSlug}/layout/tables`, 3500).then((res) => ({
          exists: res.exists,
          tables: res.exists && res.data ? (res.data.tables || null) : null
        }))
      ]);
    } catch {
      const cacheSnap = await withServerTimeout(getDocFromCache(tablesDocRef), 1500);
      docResult = {
        exists: cacheSnap.exists(),
        tables: cacheSnap.exists() ? (cacheSnap.data().tables || null) : null
      };
    }

    if (docResult.exists) {
      const rawServerTables = Array.isArray(docResult.tables) ? docResult.tables : [];
      if (isUntouchedLegacyDefaultTables(rawServerTables)) {
        setDoc(tablesDocRef, { tables: [] }).catch(() => {});
        try {
          localStorage.setItem(localTablesKey, JSON.stringify([]));
        } catch {}
        return [];
      }
      try {
        localStorage.setItem(localTablesKey, JSON.stringify(rawServerTables));
      } catch {}
      return rawServerTables;
    } else {
      const seedTables = cachedTables || [];
      setDoc(tablesDocRef, { tables: seedTables }).catch(() => {});
      try {
        localStorage.setItem(localTablesKey, JSON.stringify(seedTables));
      } catch {}
      return seedTables;
    }
  } catch (err) {
    console.warn('[Firebase] Tables layout sync fallback:', err);
    return cachedTables || [];
  }
};

/**
 * Save updated tables layout securely
 */
export const saveTablesToFirebase = async (profile: StoreProfile, tables: any[]) => {
  const storeSlug = getStoreSlug(profile);
  const tablesDocRef = doc(db, `stores/${storeSlug}/layout`, 'tables');
  try {
    localStorage.setItem(`pico_tables_cache_${storeSlug}`, JSON.stringify(tables));
  } catch {}
  try {
    await setDoc(tablesDocRef, { tables });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${storeSlug}/layout/tables`);
    }
    throw err;
  }
};

/**
 * Save store profile changes to cloud and persistent per-store local backup
 */
export const saveStoreProfileToFirebase = async (profile: StoreProfile) => {
  const storeSlug = getStoreSlug(profile);
  const profileDocRef = doc(db, `stores/${storeSlug}/layout`, 'profile');
  try {
    localStorage.setItem(`pico_store_profile_${storeSlug}`, JSON.stringify(profile));
  } catch {}
  try {
    await setDoc(profileDocRef, profile, { merge: true });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${storeSlug}/layout/profile`);
    }
    throw err;
  }
};

/**
 * Load store profile from cloud if exists.
 * Races Firestore SDK getDocFromServer against direct HTTPS REST fetch so WebChannel/VPN stalls never block login.
 * Falls back strictly to local IndexedDB cache (getDocFromCache) rather than hanging on getDoc,
 * and throws on total failure so callers never mistake an offline error for a new user.
 */
export const loadStoreProfileFromFirebase = async (email: string): Promise<StoreProfile | null> => {
  const storeSlug = emailToStoreId(email);
  const profilePath = `stores/${storeSlug}/layout/profile`;
  const profileDocRef = doc(db, `stores/${storeSlug}/layout`, 'profile');

  const sdkRead = async (): Promise<StoreProfile | null> => {
    const docSnap = await withServerTimeout(getDocFromServer(profileDocRef), 4000);
    if (!docSnap.exists()) return null;
    const data = docSnap.data() as StoreProfile;
    return {
      ...data,
      storeId: data.storeId || storeSlug,
      ownerEmail: data.ownerEmail || email
    };
  };

  const restRead = async (): Promise<StoreProfile | null> => {
    const res = await fetchFirestoreRestDoc(profilePath, 4000);
    if (!res.exists || !res.data) return null;
    const data = res.data as StoreProfile;
    return {
      ...data,
      storeId: data.storeId || storeSlug,
      ownerEmail: data.ownerEmail || email
    };
  };

  let loaded: StoreProfile | null = null;
  try {
    loaded = await firstFulfilled([sdkRead(), restRead()]);
  } catch (serverErr) {
    if (isPermissionDeniedError(serverErr)) {
      handleFirestoreError(serverErr, OperationType.GET, profilePath);
    }

    // Both server paths failed or timed out — check local IndexedDB cache ONLY (never re-hang on network)
    try {
      const cacheSnap = await withServerTimeout(getDocFromCache(profileDocRef), 1500);
      if (cacheSnap.exists()) {
        const data = cacheSnap.data() as StoreProfile;
        loaded = {
          ...data,
          storeId: data.storeId || storeSlug,
          ownerEmail: data.ownerEmail || email
        };
      } else {
        throw serverErr;
      }
    } catch {
      throw serverErr;
    }
  }

  if (loaded) {
    try {
      localStorage.setItem(`pico_store_profile_${storeSlug}`, JSON.stringify(loaded));
    } catch {}
    return loaded;
  }

  return null;
};

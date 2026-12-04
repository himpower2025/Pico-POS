import { initializeApp } from 'firebase/app';
import { 
  initializeFirestore, 
  persistentLocalCache, 
  persistentMultipleTabManager,
  collection, 
  doc, 
  getDoc, 
  getDocFromServer,
  getDocs, 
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

// Initialize Firebase with persistent local offline cache enabled automatically
const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
}, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
    // 2. Fetch server metadata timestamp from server first so cross-device edits are seen immediately
    let metaSnap;
    try {
      metaSnap = await withServerTimeout(getDocFromServer(metaDocRef), 3500);
    } catch {
      metaSnap = await getDoc(metaDocRef);
    }

    if (metaSnap.exists()) {
      const serverVersion = metaSnap.data().lastUpdated || '';

      // If version matches and we have a valid cache (even if empty), return it
      if (cachedVersion && cachedVersion === serverVersion && hasLocalCache) {
        console.log('[Firebase Cache] Menu is up to date. Loading from local storage.');
        return cachedMenu;
      }

      // Version mismatch or cold device: fetch full menu from server
      console.log('[Firebase Cache] Fetching menu from Firestore server...');
      let querySnap;
      try {
        querySnap = await withServerTimeout(getDocsFromServer(menuColRef), 4500);
      } catch {
        querySnap = await getDocs(menuColRef);
      }

      const serverMenu: MenuItem[] = [];
      const untouchedMockIds: string[] = [];

      querySnap.forEach((docSnap: QueryDocumentSnapshot) => {
        const item = { id: docSnap.id, ...docSnap.data() } as MenuItem;
        if (isUntouchedLegacyMockItem(item)) {
          untouchedMockIds.push(docSnap.id);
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
      await setDoc(metaDocRef, { lastUpdated: nowStr });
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
    let querySnap;
    try {
      querySnap = await withServerTimeout(getDocsFromServer(ordersColRef), 4500);
    } catch {
      querySnap = await getDocs(ordersColRef);
    }
    const orders: Order[] = [];
    querySnap.forEach((docSnap: QueryDocumentSnapshot) => {
      const data = docSnap.data();
      orders.push({
        ...data,
        id: docSnap.id,
        timestamp: new Date(data.timestamp)
      } as Order);
    });
    // Sort by newest first
    return orders.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  } catch (err) {
    console.error('[Firebase] Failed to fetch detailed orders:', err);
    return [];
  }
};

/**
 * Synchronize tables status securely with localStorage backup
 */
export const syncTablesWithFirebase = async (profile: StoreProfile, tables: any[]): Promise<any[]> => {
  const storeSlug = getStoreSlug(profile);
  const tablesDocRef = doc(db, `stores/${storeSlug}/layout`, 'tables');
  const localTablesKey = `pico_tables_cache_${storeSlug}`;

  let cachedTables: any[] | null = null;
  try {
    const raw = localStorage.getItem(localTablesKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) cachedTables = parsed;
    }
  } catch {}

  try {
    let docSnap;
    try {
      docSnap = await withServerTimeout(getDocFromServer(tablesDocRef), 3500);
    } catch {
      docSnap = await getDoc(tablesDocRef);
    }
    if (docSnap.exists()) {
      const serverTables = docSnap.data().tables || tables;
      try {
        localStorage.setItem(localTablesKey, JSON.stringify(serverTables));
      } catch {}
      return serverTables;
    } else {
      const seedTables = cachedTables || tables;
      await setDoc(tablesDocRef, { tables: seedTables });
      try {
        localStorage.setItem(localTablesKey, JSON.stringify(seedTables));
      } catch {}
      return seedTables;
    }
  } catch (err) {
    console.warn('[Firebase] Tables layout sync fallback:', err);
    return cachedTables || tables;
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
  await setDoc(tablesDocRef, { tables });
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
  await setDoc(profileDocRef, profile, { merge: true });
};

/**
 * Load store profile from cloud if exists.
 * Fetches from server first so cross-device updates are never masked by stale IndexedDB cache.
 * Throws on hard failure instead of returning null so callers never mistake an offline error for a new user.
 */
export const loadStoreProfileFromFirebase = async (email: string): Promise<StoreProfile | null> => {
  const storeSlug = emailToStoreId(email);
  const profileDocRef = doc(db, `stores/${storeSlug}/layout`, 'profile');

  let docSnap;
  let serverReachable = true;
  try {
    docSnap = await withServerTimeout(getDocFromServer(profileDocRef), 3500);
  } catch (serverErr) {
    serverReachable = false;
    // Offline or server timeout — try local Firestore IndexedDB cache
    docSnap = await getDoc(profileDocRef);
    if (!docSnap.exists()) {
      // Throw so callers do NOT mistake a server timeout on a cold device for a brand-new user
      throw serverErr;
    }
  }

  if (docSnap.exists()) {
    const data = docSnap.data() as StoreProfile;
    const loaded: StoreProfile = {
      ...data,
      storeId: data.storeId || storeSlug,
      ownerEmail: data.ownerEmail || email
    };
    try {
      localStorage.setItem(`pico_store_profile_${storeSlug}`, JSON.stringify(loaded));
    } catch {}
    return loaded;
  }

  return serverReachable ? null : null;
};

import React, { useState, useEffect } from 'react';
import { StoreProfile } from '../types';
import { CloudSun, Lock, Mail, ArrowRight, Sparkles, BarChart3, AlertCircle } from 'lucide-react';
import { getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  User
} from 'firebase/auth';
import { 
  loadStoreProfileFromFirebase, 
  saveStoreProfileToFirebase
} from '../services/firebaseService';

interface LoginViewProps {
  onLogin: (profile: StoreProfile) => void;
}

const ACTIVE_SUBSCRIBER_EMAILS = ['happytreebookcafe@gmail.com'];

const emailToStoreId = (email: string): string => {
  const cleaned = email.replace(/[^a-z0-9]/gi, '_').toLowerCase();
  return cleaned.slice(0, 120) || 'default_store';
};

const isActiveSubscriberEmail = (email?: string, storeId?: string): boolean => {
  const normalizedEmail = email?.trim().toLowerCase() || '';
  return (
    ACTIVE_SUBSCRIBER_EMAILS.includes(normalizedEmail) ||
    storeId === 'happytreebookcafe_gmail_com'
  );
};

const getFirebaseAuth = () => {
  const app = getApps().length > 0 ? getApp() : undefined;
  return app ? getAuth(app) : getAuth();
};

const createGoogleProvider = () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
};

const withTimeout = <T,>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallbackValue), ms))
  ]);
};

const LoginView: React.FC<LoginViewProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const googleAttemptRef = React.useRef(false);
  const loginStartedRef = React.useRef(false);
  const popupTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = React.useRef(true);

  const clearPopupTimer = () => {
    if (popupTimerRef.current) {
      clearTimeout(popupTimerRef.current);
      popupTimerRef.current = null;
    }
  };

  const resetGoogleAttempt = () => {
    clearPopupTimer();
    googleAttemptRef.current = false;
    loginStartedRef.current = false;
    if (mountedRef.current) {
      setIsGoogleLoading(false);
    }
  };

  const completeGoogleUserLogin = async (user: User) => {
    if (loginStartedRef.current || !mountedRef.current) return;
    loginStartedRef.current = true;
    clearPopupTimer();
    googleAttemptRef.current = false;
    const userEmail = user.email || `${user.uid}@google.user`;
    await processLogin(userEmail, user.displayName || undefined, user.uid);
  };

  // Handle redirect result (with timeout) & active Google auth state recovery
  useEffect(() => {
    mountedRef.current = true;
    const auth = getFirebaseAuth();

    const unsubscribe = auth.onAuthStateChanged((firebaseUser) => {
      if (
        mountedRef.current &&
        googleAttemptRef.current &&
        !loginStartedRef.current &&
        firebaseUser
      ) {
        completeGoogleUserLogin(firebaseUser);
      }
    });

    const redirectPendingRaw = (() => {
      try {
        return sessionStorage.getItem('pico_google_redirect_pending');
      } catch {
        return null;
      }
    })();

    const redirectIsRecent =
      redirectPendingRaw !== null &&
      Date.now() - Number(redirectPendingRaw) < 2 * 60 * 1000;

    if (redirectIsRecent) {
      setIsGoogleLoading(true);
    }

    withTimeout<Awaited<ReturnType<typeof getRedirectResult>> | null>(
      getRedirectResult(auth),
      4500,
      null
    )
      .then((result) => {
        try {
          sessionStorage.removeItem('pico_google_redirect_pending');
        } catch {}
        if (!mountedRef.current) return;

        const user: User | null = result?.user || (redirectIsRecent ? auth.currentUser : null);
        if (user) {
          setIsGoogleLoading(true);
          completeGoogleUserLogin(user);
        } else if (redirectIsRecent) {
          setIsGoogleLoading(false);
        }
      })
      .catch((err) => {
        try {
          sessionStorage.removeItem('pico_google_redirect_pending');
        } catch {}
        console.warn('[Firebase Auth] Redirect result error:', err);
        if (mountedRef.current) {
          setIsGoogleLoading(false);
        }
      });

    return () => {
      mountedRef.current = false;
      clearPopupTimer();
      unsubscribe();
    };
  }, []);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.trim()) {
      setErrorMsg('Please enter your store email address.');
      return;
    }
    processLogin(email.trim());
  };

  const handleCancelGoogleLogin = () => {
    resetGoogleAttempt();
    setIsLoading(false);
    setErrorMsg('Google sign-in was cancelled. You can try again anytime.');
  };

  const handleGoogleLogin = async () => {
    if (isLoading || isGoogleLoading) return;
    setErrorMsg(null);
    setIsGoogleLoading(true);
    googleAttemptRef.current = true;
    loginStartedRef.current = false;

    const auth = getFirebaseAuth();
    const provider = createGoogleProvider();

    try {
      // Race signInWithPopup against a 25s timeout so desktop/PWA/iframe popup hangs never lock the UI
      const popupPromise = signInWithPopup(auth, provider);
      const timeoutPromise = new Promise<never>((_, reject) => {
        popupTimerRef.current = setTimeout(() => {
          reject({ code: 'auth/popup-timeout', message: 'Google sign-in timed out.' });
        }, 25000);
      });

      const result = await Promise.race([popupPromise, timeoutPromise]);
      clearPopupTimer();

      if (!googleAttemptRef.current) {
        // User manually cancelled while popup was open
        return;
      }

      await completeGoogleUserLogin(result.user);
    } catch (err: any) {
      clearPopupTimer();

      // If user already cancelled manually, do not overwrite their state
      if (!googleAttemptRef.current && !loginStartedRef.current) {
        return;
      }

      // If auth actually succeeded in the background (e.g. COOP/popup race), proceed with login
      if (auth.currentUser && !loginStartedRef.current) {
        await completeGoogleUserLogin(auth.currentUser);
        return;
      }

      console.error('[Google Login Error]', err);
      const code = err?.code || '';

      if (code === 'auth/popup-blocked') {
        let inIframe = false;
        try {
          inIframe = window.self !== window.top;
        } catch {
          inIframe = true;
        }

        if (inIframe) {
          resetGoogleAttempt();
          setErrorMsg('Popup was blocked inside the embedded preview. Please allow popups for this site or open the app in a new tab to sign in with Google.');
          return;
        }

        try {
          try {
            sessionStorage.setItem('pico_google_redirect_pending', String(Date.now()));
          } catch {}

          // Fallback safety timer in case redirect does not navigate immediately
          popupTimerRef.current = setTimeout(() => {
            if (mountedRef.current && googleAttemptRef.current && !loginStartedRef.current) {
              resetGoogleAttempt();
              setErrorMsg('Browser blocked the Google sign-in redirect. Please allow popups for this site and try again.');
            }
          }, 3500);

          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr: any) {
          try {
            sessionStorage.removeItem('pico_google_redirect_pending');
          } catch {}
          resetGoogleAttempt();
          setErrorMsg('Popup was blocked by your browser. Please allow popups for this site or sign in with your email above.');
          return;
        }
      } else if (code === 'auth/popup-timeout') {
        setErrorMsg('Google sign-in window did not respond in time. Please make sure popups are allowed and try again.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Google sign-in window was closed before completing. Please try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(`Domain "${window.location.hostname}" is not yet authorized for Google Sign-In in Firebase Console. You can add it in Firebase Auth settings, or sign in with your store email above.`);
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg('Google Sign-In provider is not enabled in Firebase Console. Please enable it or use email sign-in above.');
      } else {
        setErrorMsg(err?.message || 'Unable to connect to Google Sign-In. Please try again or sign in with email.');
      }
      resetGoogleAttempt();
    }
  };

  const processLogin = async (userEmail: string, displayName?: string, uid?: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    const storeSlug = emailToStoreId(userEmail);
    const isSubscribed = isActiveSubscriberEmail(userEmail, storeSlug);
    const localProfileKey = `pico_store_profile_${storeSlug}`;

    let localBackup: StoreProfile | null = null;
    try {
      const rawBackup = localStorage.getItem(localProfileKey);
      if (rawBackup) {
        localBackup = JSON.parse(rawBackup) as StoreProfile;
      }
    } catch {
      localBackup = null;
    }

    const applySubscriberStatus = (p: StoreProfile): { profile: StoreProfile; changed: boolean } => {
      if (isSubscribed && (!p.subscriptionStatus || p.subscriptionStatus === 'none')) {
        const now = new Date();
        const nextBilling = new Date(now);
        nextBilling.setMonth(now.getMonth() + 1);
        return {
          changed: true,
          profile: {
            ...p,
            subscriptionStatus: 'monthly',
            subscriptionMonthsPaid: Math.max(1, p.subscriptionMonthsPaid || 0),
            subscriptionStartDate: p.subscriptionStartDate || now.toLocaleDateString(),
            subscriptionNextBillingDate: p.subscriptionNextBillingDate || nextBilling.toLocaleDateString(),
            updatedAt: new Date().toISOString()
          }
        };
      }
      return { profile: p, changed: false };
    };

    const buildDefaultProfile = (): StoreProfile => {
      const isDemo = userEmail.includes('demo');
      const storeName = isDemo
        ? 'Blue Bottle Demo'
        : displayName
          ? `${displayName.split(' ')[0]}'s Cafe`
          : 'Pico Cafe';

      const now = new Date();
      const nextBilling = new Date(now);
      nextBilling.setMonth(now.getMonth() + 1);

      return {
        storeId: storeSlug,
        ownerId: uid || storeSlug,
        ownerEmail: userEmail,
        name: storeName,
        location: isDemo ? 'Gangnam, Seoul' : '',
        currency: isDemo ? 'KRW' : 'USD',
        taxRate: isDemo ? 10 : 13,
        panNumber: isDemo ? '123-456-7890' : '',
        logoIcon: isDemo ? 'coffee' : 'cloud',
        themeColor: isDemo ? 'bg-indigo-900' : 'bg-indigo-600',
        subscriptionStatus: isSubscribed ? 'monthly' : 'none',
        subscriptionMonthsPaid: isSubscribed ? 1 : 0,
        updatedAt: now.toISOString(),
        ...(isSubscribed
          ? {
              subscriptionStartDate: now.toLocaleDateString(),
              subscriptionNextBillingDate: nextBilling.toLocaleDateString()
            }
          : {})
      };
    };

    const triggerSmoothLogin = async (targetProfile: StoreProfile) => {
      if (mountedRef.current) {
        setIsTransitioning(true);
      }
      await new Promise((resolve) => setTimeout(resolve, 240));
      onLogin(targetProfile);
    };

    try {
      // Wait up to 9s with a distinct timeout sentinel so slow connections NEVER look like a brand-new user
      const result = await withTimeout<StoreProfile | null | '__TIMEOUT__'>(
        loadStoreProfileFromFirebase(userEmail),
        9000,
        '__TIMEOUT__'
      );

      if (result === '__TIMEOUT__') {
        if (localBackup) {
          const { profile: finalProfile } = applySubscriberStatus(localBackup);
          try {
            localStorage.setItem(localProfileKey, JSON.stringify(finalProfile));
          } catch {}
          await triggerSmoothLogin(finalProfile);
        } else {
          setErrorMsg('Connection timed out while loading your saved store settings. Please check your internet connection (or disable VPN/ad-blocker) and try again.');
        }
        return;
      }

      let profile: StoreProfile;
      let shouldSaveToCloud = false;

      if (!result) {
        if (localBackup) {
          // Restore local backup if cloud doc wasn't synced yet instead of wiping settings
          profile = localBackup;
          shouldSaveToCloud = true;
        } else {
          // Confirmed genuinely new store: initialize clean default profile
          profile = buildDefaultProfile();
          shouldSaveToCloud = true;
        }
      } else {
        // Cloud profile found — keep local backup if it has a strictly newer timestamp (e.g. offline edits)
        const localTs = localBackup?.updatedAt ? new Date(localBackup.updatedAt).getTime() : 0;
        const cloudTs = result.updatedAt ? new Date(result.updatedAt).getTime() : 0;
        if (localBackup && localTs > cloudTs) {
          profile = localBackup;
          shouldSaveToCloud = true;
        } else {
          profile = result;
        }
      }

      const subResult = applySubscriberStatus(profile);
      profile = subResult.profile;
      if (subResult.changed) {
        shouldSaveToCloud = true;
      }

      try {
        localStorage.setItem(localProfileKey, JSON.stringify(profile));
      } catch {}

      if (shouldSaveToCloud) {
        saveStoreProfileToFirebase(profile).catch(err => {
          console.warn('[Firebase Login] Background profile sync deferred:', err);
        });
      }

      await triggerSmoothLogin(profile);
    } catch (err) {
      console.error('[Firebase Login] Error loading profile:', err);
      if (localBackup) {
        const { profile: finalProfile } = applySubscriberStatus(localBackup);
        await triggerSmoothLogin(finalProfile);
      } else {
        const msg = err instanceof Error ? err.message : '';
        const isTimeout = msg.includes('SERVER_READ_TIMEOUT') || (err as any)?.name === 'AbortError';
        setErrorMsg(
          isTimeout
            ? 'Connection timed out while loading your saved store settings. Please check your internet connection (or disable VPN/ad-blocker) and try again.'
            : 'Unable to load your store settings from the cloud. Please check your internet connection and try again.'
        );
      }
    } finally {
      googleAttemptRef.current = false;
      loginStartedRef.current = false;
      clearPopupTimer();
      if (mountedRef.current) {
        setIsLoading(false);
        setIsGoogleLoading(false);
      }
    }
  };

  const busy = isLoading || isGoogleLoading || isTransitioning;

  return (
    <div
      className={`min-h-screen flex items-center justify-center bg-gray-100 p-4 transition-all duration-300 ease-out ${
        isTransitioning ? 'opacity-0 scale-[0.985]' : 'opacity-100 scale-100'
      }`}
    >
      <div className="flex w-full max-w-5xl bg-white rounded-3xl shadow-2xl overflow-hidden flex-col md:flex-row">
        
        {/* Left Side - Brand / Art */}
        <div className="w-full md:w-1/2 bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 p-8 md:p-12 flex flex-col justify-between text-white relative overflow-hidden min-h-[200px]">
          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-6">
                <div className="p-3 bg-white/20 rounded-2xl backdrop-blur-md shadow-inner border border-white/10">
                    <CloudSun size={36} className="text-white" />
                </div>
                <div>
                    <h1 className="text-4xl font-bold tracking-tight">Pico</h1>
                    <p className="text-indigo-200 text-sm font-medium tracking-wide">Smart POS & Analytics</p>
                </div>
            </div>
            <p className="text-indigo-100 text-lg font-light leading-relaxed max-w-xs">
              Small but mighty. <br/>
              The intelligent way to run your cafe.
            </p>
          </div>
          
          <div className="relative z-10 space-y-4 hidden md:block mt-12">
             <div className="flex items-center gap-4 bg-white/10 p-4 rounded-xl backdrop-blur-md border border-white/10 hover:bg-white/20 transition cursor-default">
                <div className="p-2 bg-indigo-400 rounded-lg text-indigo-950"><Sparkles size={20} /></div>
                <div>
                   <p className="font-bold">AI Forecasting</p>
                   <p className="text-xs text-indigo-100">Predict demand before it happens</p>
                </div>
             </div>
             <div className="flex items-center gap-4 bg-white/10 p-4 rounded-xl backdrop-blur-md border border-white/10 hover:bg-white/20 transition cursor-default">
                <div className="p-2 bg-violet-400 rounded-lg text-violet-950"><BarChart3 size={20} /></div>
                <div>
                   <p className="font-bold">Smart Insights</p>
                   <p className="text-xs text-indigo-100">Visualize your growth instantly</p>
                </div>
             </div>
          </div>

          {/* Decorative Circles */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-purple-500/30 rounded-full -translate-y-1/3 translate-x-1/3 blur-[80px]"></div>
          <div className="absolute bottom-0 left-0 w-72 h-72 bg-indigo-400/20 rounded-full translate-y-1/2 -translate-x-1/2 blur-[60px]"></div>
        </div>

        {/* Right Side - Login Form */}
        <div className="w-full md:w-1/2 p-8 md:p-12 flex flex-col justify-center bg-white">
          <div className="mb-6">
            <h2 className="text-2xl md:text-3xl font-bold text-gray-900">Store Access</h2>
            <p className="text-gray-500 mt-2">Log in to manage your business across any device.</p>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-500" />
              <span className="leading-relaxed font-medium">{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Email</label>
              <div className="relative">
                <input 
                  type="email" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="manager@pico.app"
                  className="w-full pl-10 pr-4 py-3 border border-gray-200 bg-gray-50 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition"
                  required
                />
                <Mail className="absolute left-3 top-3.5 text-gray-400" size={20} />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Password</label>
              <div className="relative">
                <input 
                  type="password" 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-3 border border-gray-200 bg-gray-50 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition"
                  required
                />
                <Lock className="absolute left-3 top-3.5 text-gray-400" size={20} />
              </div>
            </div>

            <div className="flex items-center justify-between text-sm">
               <label className="flex items-center gap-2 text-gray-600 cursor-pointer">
                 <input type="checkbox" className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                 Remember me
               </label>
               <span className="text-xs text-gray-400">Any device sync</span>
            </div>

            <button 
              type="submit" 
              disabled={busy}
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed transform active:scale-95 cursor-pointer"
            >
              {isLoading && !isGoogleLoading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <>Sign In <ArrowRight size={20} /></>
              )}
            </button>
          </form>

          {/* Google Login Section */}
          <div className="relative my-8">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-200"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-3 bg-white text-gray-500 font-medium">Or continue with</span>
            </div>
          </div>

          <button 
            type="button"
            onClick={handleGoogleLogin}
            disabled={busy}
            className="w-full bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-bold py-3.5 rounded-xl shadow-sm transition-all flex items-center justify-center gap-3 disabled:opacity-70 disabled:cursor-not-allowed group cursor-pointer"
          >
            {isGoogleLoading ? (
              <>
                <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                <span>Connecting to Google...</span>
              </>
            ) : (
              <>
                {/* Google G Logo SVG */}
                <svg className="w-5 h-5 group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
                <span>Google Account</span>
              </>
            )}
          </button>

          {isGoogleLoading && (
            <button
              type="button"
              onClick={handleCancelGoogleLogin}
              className="w-full mt-2.5 text-xs font-semibold text-gray-500 hover:text-gray-700 py-1.5 transition cursor-pointer"
            >
              Cancel Google Sign-In
            </button>
          )}

          <div className="mt-10 text-center">
            <p className="text-xs text-gray-400 font-medium uppercase tracking-widest">Developed & Maintained by</p>
            <p className="text-sm text-gray-600 font-bold mt-1">Himpower Pvt. Ltd.</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginView;
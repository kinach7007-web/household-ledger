import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  User,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import { ReminderSettings, UserProfile } from '../types/ledger';
import {
  DEFAULT_REMINDER_SETTINGS,
  parseReminderSettings,
  sanitizeReminderSettings,
} from '../utils/reminder';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isVerified: boolean;
  isAdmin: boolean;
  isSuspended: boolean;
  suspendedReason: string | undefined;
  signUpWithEmail: (displayName: string, email: string, password: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  sendResetPassword: (email: string) => Promise<void>;
  updateDisplayName: (nextName: string) => Promise<void>;
  updateReminderSettings: (settings: ReminderSettings) => Promise<void>;
  dismissReminderToday: (todayISO: string) => Promise<void>;
  changePassword: (currentPassword: string, nextPassword: string) => Promise<void>;
  deleteAccountWithData: (currentPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatTimestampISO(value: unknown): string | undefined {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  return undefined;
}

async function deleteCollectionInChunks(collectionPath: string) {
  const snap = await getDocs(collection(db, collectionPath));
  if (snap.empty) return;
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db);
    for (const d of docs.slice(i, i + 400)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);

  const checkAdminRole = useCallback(async (firebaseUser: User) => {
    if (!firebaseUser.emailVerified) {
      setIsAdmin(false);
      return;
    }
    try {
      const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
      setIsAdmin(adminSnap.exists());
    } catch {
      setIsAdmin(false);
    }
  }, []);

  const syncVerifiedUserProfile = useCallback(async (firebaseUser: User) => {
    if (!firebaseUser.emailVerified || !firebaseUser.email) {
      setProfile(null);
      return;
    }

    const userDocPath = `users/${firebaseUser.uid}`;
    const userRef = doc(db, 'users', firebaseUser.uid);

    try {
      const snap = await getDoc(userRef);
      const safeName = (
        firebaseUser.displayName?.trim() ||
        firebaseUser.email.split('@')[0] ||
        '사용자'
      ).slice(0, 40);
      const safeEmail = firebaseUser.email.trim().slice(0, 120);

      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: firebaseUser.uid,
          displayName: safeName,
          email: safeEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setProfile({
          uid: firebaseUser.uid,
          displayName: safeName,
          email: safeEmail,
          createdAt: new Date().toISOString(),
        });
      } else {
        const data = snap.data();
        if (data.email !== safeEmail) {
          await updateDoc(userRef, {
            email: safeEmail,
            updatedAt: serverTimestamp(),
          });
        }
        setProfile({
          uid: firebaseUser.uid,
          displayName:
            typeof data.displayName === 'string' && data.displayName.trim()
              ? data.displayName
              : safeName,
          email: safeEmail,
          createdAt: formatTimestampISO(data.createdAt),
          isSuspended: data.isSuspended === true,
          suspendedReason:
            typeof data.suspendedReason === 'string' ? data.suspendedReason : undefined,
          reminderSettings: parseReminderSettings(data.reminderSettings),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userDocPath);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        try {
          await Promise.all([syncVerifiedUserProfile(nextUser), checkAdminRole(nextUser)]);
        } catch (err) {
          console.error('Failed to sync user profile:', err);
        }
      } else {
        setProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [syncVerifiedUserProfile, checkAdminRole]);

  // Real-time listener on the owner's profile so admin suspension takes effect immediately
  const activeVerifiedUid = user && user.emailVerified ? user.uid : null;
  useEffect(() => {
    if (!activeVerifiedUid) return;
    const userRef = doc(db, 'users', activeVerifiedUid);
    const unsubscribe = onSnapshot(
      userRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setProfile((prev) => ({
          uid: activeVerifiedUid,
          displayName:
            typeof data.displayName === 'string' && data.displayName.trim()
              ? data.displayName
              : prev?.displayName ?? '사용자',
          email: typeof data.email === 'string' ? data.email : prev?.email ?? '',
          createdAt: formatTimestampISO(data.createdAt) ?? prev?.createdAt,
          isSuspended: data.isSuspended === true,
          suspendedReason:
            typeof data.suspendedReason === 'string' ? data.suspendedReason : undefined,
          reminderSettings: parseReminderSettings(data.reminderSettings),
        }));
      },
      (err) => {
        console.error('Profile listener error:', err);
      }
    );
    return unsubscribe;
  }, [activeVerifiedUid]);

  const signUpWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      const cleanName = displayName.trim().slice(0, 40);
      const cleanEmail = email.trim();
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await updateProfile(cred.user, { displayName: cleanName });
      await sendEmailVerification(cred.user);
      setUser(auth.currentUser);
      setProfile(null);
      setIsAdmin(false);
    },
    []
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user.emailVerified) {
        await cred.user.getIdToken(true);
        await Promise.all([syncVerifiedUserProfile(cred.user), checkAdminRole(cred.user)]);
      } else {
        setIsAdmin(false);
      }
      setUser(cred.user);
    },
    [syncVerifiedUserProfile, checkAdminRole]
  );

  const logout = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setProfile(null);
    setIsAdmin(false);
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('로그인이 필요합니다.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    if (refreshed.emailVerified) {
      await refreshed.getIdToken(true);
      setUser(refreshed);
      await Promise.all([syncVerifiedUserProfile(refreshed), checkAdminRole(refreshed)]);
      return true;
    }
    return false;
  }, [syncVerifiedUserProfile, checkAdminRole]);

  const sendResetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const updateDisplayName = useCallback(async (nextName: string) => {
    const current = auth.currentUser;
    if (!current || !current.emailVerified) throw new Error('인증된 로그인이 필요합니다.');
    const trimmed = nextName.trim().slice(0, 40);
    if (!trimmed) throw new Error('표시 이름을 입력해 주세요.');

    await updateProfile(current, { displayName: trimmed });
    const userPath = `users/${current.uid}`;
    try {
      await updateDoc(doc(db, 'users', current.uid), {
        displayName: trimmed,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev
          ? { ...prev, displayName: trimmed }
          : { uid: current.uid, displayName: trimmed, email: current.email ?? '' }
      );
      setUser(current);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }, []);

  const updateReminderSettings = useCallback(async (settings: ReminderSettings) => {
    const current = auth.currentUser;
    if (!current || !current.emailVerified) throw new Error('인증된 로그인이 필요합니다.');
    const clean = sanitizeReminderSettings(settings);
    const userPath = `users/${current.uid}`;
    try {
      await updateDoc(doc(db, 'users', current.uid), {
        reminderSettings: clean,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) => (prev ? { ...prev, reminderSettings: clean } : prev));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }, []);

  const dismissReminderToday = useCallback(
    async (todayISO: string) => {
      const base = profile?.reminderSettings ?? DEFAULT_REMINDER_SETTINGS;
      await updateReminderSettings({
        ...base,
        dismissedDate: todayISO,
      });
    },
    [profile?.reminderSettings, updateReminderSettings]
  );

  const changePassword = useCallback(
    async (currentPassword: string, nextPassword: string) => {
      const current = auth.currentUser;
      if (!current || !current.email) throw new Error('로그인이 필요합니다.');
      const credential = EmailAuthProvider.credential(current.email, currentPassword);
      await reauthenticateWithCredential(current, credential);
      await updatePassword(current, nextPassword);
    },
    []
  );

  const deleteAccountWithData = useCallback(async (currentPassword: string) => {
    const current = auth.currentUser;
    if (!current || !current.email) throw new Error('로그인이 필요합니다.');

    const credential = EmailAuthProvider.credential(current.email, currentPassword);
    await reauthenticateWithCredential(current, credential);

    const uid = current.uid;
    try {
      // Delete expenses first, then tags, accounts, and profile doc while still authenticated
      await deleteCollectionInChunks(`users/${uid}/expenses`);
      await deleteCollectionInChunks(`users/${uid}/tags`);
      await deleteCollectionInChunks(`users/${uid}/accounts`);
      await deleteDoc(doc(db, 'users', uid));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
    }

    await deleteUser(current);
    setUser(null);
    setProfile(null);
  }, []);

  const isVerified = Boolean(user && user.emailVerified);
  const isSuspended = Boolean(profile?.isSuspended);
  const suspendedReason = profile?.suspendedReason;

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        isVerified,
        isAdmin: isVerified && isAdmin && !isSuspended,
        isSuspended,
        suspendedReason,
        signUpWithEmail,
        signInWithEmail,
        logout,
        resendVerificationEmail,
        refreshVerificationStatus,
        sendResetPassword,
        updateDisplayName,
        updateReminderSettings,
        dismissReminderToday,
        changePassword,
        deleteAccountWithData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

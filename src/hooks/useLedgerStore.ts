import { useCallback, useEffect, useState } from 'react';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { SEED_ACCOUNTS, SEED_EXPENSES, SEED_TAGS } from '../data/seedData';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  AccountPurpose,
  BankAccount,
  ExpenseItem,
  ExpenseTag,
  ExpenseType,
  LedgerSnapshot,
} from '../types/ledger';

const LEGACY_STORAGE_KEY = 'jichul_ledger_v1';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_PURPOSES: AccountPurpose[] = ['사업용', '개인용', '세금·고정비', '카드결제'];
const MAX_AMOUNT = 100000000000;

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function toSafeId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned && SAFE_ID_RE.test(cleaned) ? cleaned : createId(prefix);
}

function toISOString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function clampAmount(val: number): number {
  const rounded = Math.round(Number(val));
  if (!Number.isFinite(rounded) || rounded < 1) return 1;
  return Math.min(rounded, MAX_AMOUNT);
}

function clampOptionalLimit(val: number | undefined): number | undefined {
  if (val === undefined || val === null) return undefined;
  const rounded = Math.round(Number(val));
  if (!Number.isFinite(rounded) || rounded <= 0) return undefined;
  return Math.min(rounded, MAX_AMOUNT);
}

function safeColor(raw: string): string {
  return HEX_COLOR_RE.test(raw) ? raw : '#334155';
}

function safePurpose(raw: string): AccountPurpose {
  return VALID_PURPOSES.includes(raw as AccountPurpose) ? (raw as AccountPurpose) : '사업용';
}

function safeExpenseType(raw: string): ExpenseType {
  return raw === 'fixed' ? 'fixed' : 'variable';
}

function readLegacyBackup(): LedgerSnapshot | null {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LedgerSnapshot>;
    if (
      Array.isArray(parsed.accounts) &&
      Array.isArray(parsed.tags) &&
      Array.isArray(parsed.expenses) &&
      (parsed.accounts.length > 0 || parsed.tags.length > 0 || parsed.expenses.length > 0)
    ) {
      return {
        version: 1,
        accounts: parsed.accounts,
        tags: parsed.tags,
        expenses: parsed.expenses,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function useLedgerStore(uid: string | null, enabled: boolean) {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [tags, setTags] = useState<ExpenseTag[]>([]);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [legacyBackup, setLegacyBackup] = useState<LedgerSnapshot | null>(() =>
    readLegacyBackup()
  );

  // Real-time Firestore listeners (strictly gated on authReady & verified uid)
  useEffect(() => {
    if (!enabled || !uid) {
      setAccounts([]);
      setTags([]);
      setExpenses([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    let readyFlags = { accounts: false, tags: false, expenses: false };
    const markReady = (key: keyof typeof readyFlags) => {
      readyFlags = { ...readyFlags, [key]: true };
      if (readyFlags.accounts && readyFlags.tags && readyFlags.expenses) {
        setLoading(false);
      }
    };

    const accountsPath = `users/${uid}/accounts`;
    const tagsPath = `users/${uid}/tags`;
    const expensesPath = `users/${uid}/expenses`;

    const accountsQuery = query(
      collection(db, accountsPath),
      where('ownerId', '==', uid),
      limit(100)
    );
    const tagsQuery = query(
      collection(db, tagsPath),
      where('ownerId', '==', uid),
      limit(200)
    );
    const expensesQuery = query(
      collection(db, expensesPath),
      where('ownerId', '==', uid),
      limit(2000)
    );

    const unsubAccounts = onSnapshot(
      accountsQuery,
      (snap) => {
        const list: BankAccount[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            bankName: String(data.bankName ?? ''),
            lastFour: typeof data.lastFour === 'string' && data.lastFour ? data.lastFour : undefined,
            purpose: safePurpose(String(data.purpose ?? '사업용')),
            monthlyLimit:
              typeof data.monthlyLimit === 'number' && data.monthlyLimit > 0
                ? data.monthlyLimit
                : undefined,
            color: safeColor(String(data.color ?? '#334155')),
            createdAt: toISOString(data.createdAt),
          };
        });
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setAccounts(list);
        markReady('accounts');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, accountsPath);
      }
    );

    const unsubTags = onSnapshot(
      tagsQuery,
      (snap) => {
        const list: ExpenseTag[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            color: safeColor(String(data.color ?? '#334155')),
            monthlyTarget:
              typeof data.monthlyTarget === 'number' && data.monthlyTarget > 0
                ? data.monthlyTarget
                : undefined,
          };
        });
        list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
        setTags(list);
        markReady('tags');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, tagsPath);
      }
    );

    const unsubExpenses = onSnapshot(
      expensesQuery,
      (snap) => {
        const list: ExpenseItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            date: String(data.date ?? ''),
            amount: Number(data.amount ?? 0),
            description: String(data.description ?? ''),
            accountId: String(data.accountId ?? ''),
            tagIds: Array.isArray(data.tagIds)
              ? data.tagIds.filter((id): id is string => typeof id === 'string')
              : [],
            expenseType: safeExpenseType(String(data.expenseType ?? 'variable')),
            memo: typeof data.memo === 'string' && data.memo ? data.memo : undefined,
            createdAt: toISOString(data.createdAt),
          };
        });
        list.sort(
          (a, b) =>
            b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
        );
        setExpenses(list);
        markReady('expenses');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, expensesPath);
      }
    );

    return () => {
      unsubAccounts();
      unsubTags();
      unsubExpenses();
    };
  }, [uid, enabled]);

  // --- Accounts ---
  const addAccount = useCallback(
    async (payload: Omit<BankAccount, 'id' | 'createdAt'>): Promise<BankAccount> => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const id = createId('acc');
      const path = `users/${uid}/accounts/${id}`;
      const limitVal = clampOptionalLimit(payload.monthlyLimit);
      const lastFourDigits = (payload.lastFour ?? '').replace(/[^0-9]/g, '').slice(0, 4);

      const docData: Record<string, unknown> = {
        ownerId: uid,
        name: payload.name.trim().slice(0, 40),
        bankName: payload.bankName.trim().slice(0, 24),
        purpose: safePurpose(payload.purpose),
        color: safeColor(payload.color),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (lastFourDigits) docData.lastFour = lastFourDigits;
      if (limitVal !== undefined) docData.monthlyLimit = limitVal;

      try {
        await setDoc(doc(db, 'users', uid, 'accounts', id), docData);
        return {
          ...payload,
          id,
          name: String(docData.name),
          bankName: String(docData.bankName),
          lastFour: lastFourDigits || undefined,
          monthlyLimit: limitVal,
          color: String(docData.color),
          createdAt: new Date().toISOString(),
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const updateAccount = useCallback(
    async (id: string, payload: Omit<BankAccount, 'id' | 'createdAt'>) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const path = `users/${uid}/accounts/${id}`;
      const limitVal = clampOptionalLimit(payload.monthlyLimit);
      const lastFourDigits = (payload.lastFour ?? '').replace(/[^0-9]/g, '').slice(0, 4);

      const docData: Record<string, unknown> = {
        name: payload.name.trim().slice(0, 40),
        bankName: payload.bankName.trim().slice(0, 24),
        purpose: safePurpose(payload.purpose),
        color: safeColor(payload.color),
        lastFour: lastFourDigits ? lastFourDigits : deleteField(),
        monthlyLimit: limitVal !== undefined ? limitVal : deleteField(),
        updatedAt: serverTimestamp(),
      };

      try {
        await updateDoc(doc(db, 'users', uid, 'accounts', id), docData);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const deleteAccount = useCallback(
    async (id: string) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const path = `users/${uid}/accounts/${id}`;
      const linked = expenses.filter((e) => e.accountId === id);

      try {
        // Delete linked expenses in chunks first, then the account itself
        for (let i = 0; i < linked.length; i += 390) {
          const batch = writeBatch(db);
          for (const exp of linked.slice(i, i + 390)) {
            batch.delete(doc(db, 'users', uid, 'expenses', exp.id));
          }
          await batch.commit();
        }
        await deleteDoc(doc(db, 'users', uid, 'accounts', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [uid, expenses]
  );

  // --- Tags ---
  const addTag = useCallback(
    async (payload: Omit<ExpenseTag, 'id'>): Promise<ExpenseTag> => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const id = createId('tag');
      const path = `users/${uid}/tags/${id}`;
      const targetVal = clampOptionalLimit(payload.monthlyTarget);

      const docData: Record<string, unknown> = {
        ownerId: uid,
        name: payload.name.trim().slice(0, 24),
        color: safeColor(payload.color),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (targetVal !== undefined) docData.monthlyTarget = targetVal;

      try {
        await setDoc(doc(db, 'users', uid, 'tags', id), docData);
        return {
          id,
          name: String(docData.name),
          color: String(docData.color),
          monthlyTarget: targetVal,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const updateTag = useCallback(
    async (id: string, payload: Omit<ExpenseTag, 'id'>) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const path = `users/${uid}/tags/${id}`;
      const targetVal = clampOptionalLimit(payload.monthlyTarget);

      const docData: Record<string, unknown> = {
        name: payload.name.trim().slice(0, 24),
        color: safeColor(payload.color),
        monthlyTarget: targetVal !== undefined ? targetVal : deleteField(),
        updatedAt: serverTimestamp(),
      };

      try {
        await updateDoc(doc(db, 'users', uid, 'tags', id), docData);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const deleteTag = useCallback(
    async (id: string) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const path = `users/${uid}/tags/${id}`;
      const affected = expenses.filter((e) => e.tagIds.includes(id));

      try {
        for (let i = 0; i < affected.length; i += 390) {
          const batch = writeBatch(db);
          for (const exp of affected.slice(i, i + 390)) {
            batch.update(doc(db, 'users', uid, 'expenses', exp.id), {
              tagIds: exp.tagIds.filter((tid) => tid !== id).slice(0, 10),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        await deleteDoc(doc(db, 'users', uid, 'tags', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [uid, expenses]
  );

  // --- Expenses ---
  const addExpense = useCallback(
    async (payload: Omit<ExpenseItem, 'id' | 'createdAt'>): Promise<ExpenseItem> => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const id = createId('exp');
      const path = `users/${uid}/expenses/${id}`;
      const amount = clampAmount(payload.amount);
      const dateStr = ISO_DATE_RE.test(payload.date)
        ? payload.date
        : new Date().toISOString().slice(0, 10);
      const safeTags = payload.tagIds.filter((t) => SAFE_ID_RE.test(t)).slice(0, 10);
      const memoClean = payload.memo?.trim().slice(0, 120);

      const docData: Record<string, unknown> = {
        ownerId: uid,
        date: dateStr,
        amount,
        description: payload.description.trim().slice(0, 80),
        accountId: payload.accountId,
        tagIds: safeTags,
        expenseType: safeExpenseType(payload.expenseType),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (memoClean) docData.memo = memoClean;

      try {
        await setDoc(doc(db, 'users', uid, 'expenses', id), docData);
        return {
          ...payload,
          id,
          date: dateStr,
          amount,
          description: String(docData.description),
          tagIds: safeTags,
          memo: memoClean || undefined,
          createdAt: new Date().toISOString(),
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const addExpensesBatch = useCallback(
    async (payloads: Omit<ExpenseItem, 'id' | 'createdAt'>[]): Promise<ExpenseItem[]> => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      if (payloads.length === 0) return [];
      const createdItems: ExpenseItem[] = [];
      const collectionPath = `users/${uid}/expenses`;

      try {
        for (let i = 0; i < payloads.length; i += 400) {
          const chunk = payloads.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const payload of chunk) {
            const id = createId('exp');
            const amount = clampAmount(payload.amount);
            const dateStr = ISO_DATE_RE.test(payload.date)
              ? payload.date
              : new Date().toISOString().slice(0, 10);
            const safeTags = payload.tagIds.filter((t) => SAFE_ID_RE.test(t)).slice(0, 10);
            const memoClean = payload.memo?.trim().slice(0, 120);

            const docData: Record<string, unknown> = {
              ownerId: uid,
              date: dateStr,
              amount,
              description: payload.description.trim().slice(0, 80),
              accountId: payload.accountId,
              tagIds: safeTags,
              expenseType: safeExpenseType(payload.expenseType),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (memoClean) docData.memo = memoClean;

            batch.set(doc(db, 'users', uid, 'expenses', id), docData);
            createdItems.push({
              ...payload,
              id,
              date: dateStr,
              amount,
              description: String(docData.description),
              tagIds: safeTags,
              memo: memoClean || undefined,
              createdAt: new Date().toISOString(),
            });
          }
          await batch.commit();
        }
        return createdItems;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, collectionPath);
      }
    },
    [uid]
  );

  const updateExpense = useCallback(
    async (id: string, payload: Omit<ExpenseItem, 'id' | 'createdAt'>) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const path = `users/${uid}/expenses/${id}`;
      const amount = clampAmount(payload.amount);
      const dateStr = ISO_DATE_RE.test(payload.date)
        ? payload.date
        : new Date().toISOString().slice(0, 10);
      const safeTags = payload.tagIds.filter((t) => SAFE_ID_RE.test(t)).slice(0, 10);
      const memoClean = payload.memo?.trim().slice(0, 120);

      const docData: Record<string, unknown> = {
        date: dateStr,
        amount,
        description: payload.description.trim().slice(0, 80),
        accountId: payload.accountId,
        tagIds: safeTags,
        expenseType: safeExpenseType(payload.expenseType),
        memo: memoClean ? memoClean : deleteField(),
        updatedAt: serverTimestamp(),
      };

      try {
        await updateDoc(doc(db, 'users', uid, 'expenses', id), docData);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const deleteExpense = useCallback(
    async (id: string) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const path = `users/${uid}/expenses/${id}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'expenses', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  // --- Bulk / Backup / Restore / Sample ---
  const commitSnapshotToCloud = useCallback(
    async (snapshot: LedgerSnapshot, replaceExisting: boolean) => {
      if (!uid) throw new Error('로그인이 필요합니다.');
      const rootPath = `users/${uid}`;

      try {
        if (replaceExisting) {
          for (let i = 0; i < expenses.length; i += 400) {
            const batch = writeBatch(db);
            for (const e of expenses.slice(i, i + 400)) {
              batch.delete(doc(db, 'users', uid, 'expenses', e.id));
            }
            await batch.commit();
          }
          for (let i = 0; i < tags.length; i += 400) {
            const batch = writeBatch(db);
            for (const t of tags.slice(i, i + 400)) {
              batch.delete(doc(db, 'users', uid, 'tags', t.id));
            }
            await batch.commit();
          }
          for (let i = 0; i < accounts.length; i += 400) {
            const batch = writeBatch(db);
            for (const a of accounts.slice(i, i + 400)) {
              batch.delete(doc(db, 'users', uid, 'accounts', a.id));
            }
            await batch.commit();
          }
        }

        // Map IDs safely so Firestore path variables satisfy isValidId()
        const accountIdMap = new Map<string, string>();
        const tagIdMap = new Map<string, string>();

        // 1. Write accounts first so existsAfter check on expenses always succeeds
        for (let i = 0; i < snapshot.accounts.length; i += 400) {
          const batch = writeBatch(db);
          for (const acc of snapshot.accounts.slice(i, i + 400)) {
            const safeAccId = toSafeId(acc.id, 'acc');
            accountIdMap.set(acc.id, safeAccId);
            const limitVal = clampOptionalLimit(acc.monthlyLimit);
            const lastFour = (acc.lastFour ?? '').replace(/[^0-9]/g, '').slice(0, 4);
            const data: Record<string, unknown> = {
              ownerId: uid,
              name: String(acc.name || '통장').trim().slice(0, 40),
              bankName: String(acc.bankName || '은행').trim().slice(0, 24),
              purpose: safePurpose(acc.purpose),
              color: safeColor(acc.color),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (lastFour) data.lastFour = lastFour;
            if (limitVal !== undefined) data.monthlyLimit = limitVal;
            batch.set(doc(db, 'users', uid, 'accounts', safeAccId), data);
          }
          await batch.commit();
        }

        // 2. Write tags
        for (let i = 0; i < snapshot.tags.length; i += 400) {
          const batch = writeBatch(db);
          for (const tag of snapshot.tags.slice(i, i + 400)) {
            const safeTagId = toSafeId(tag.id, 'tag');
            tagIdMap.set(tag.id, safeTagId);
            const targetVal = clampOptionalLimit(tag.monthlyTarget);
            const data: Record<string, unknown> = {
              ownerId: uid,
              name: String(tag.name || '태그').trim().slice(0, 24),
              color: safeColor(tag.color),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (targetVal !== undefined) data.monthlyTarget = targetVal;
            batch.set(doc(db, 'users', uid, 'tags', safeTagId), data);
          }
          await batch.commit();
        }

        // 3. Write expenses referencing safe accounts
        const fallbackAccId =
          snapshot.accounts.length > 0
            ? accountIdMap.get(snapshot.accounts[0].id)
            : accounts[0]?.id;

        if (fallbackAccId) {
          const validExpenseRows = snapshot.expenses.filter(
            (e) => e && Number(e.amount) >= 1 && String(e.description ?? '').trim().length > 0
          );
          for (let i = 0; i < validExpenseRows.length; i += 400) {
            const batch = writeBatch(db);
            for (const exp of validExpenseRows.slice(i, i + 400)) {
              const safeExpId = toSafeId(exp.id, 'exp');
              const mappedAccId = accountIdMap.get(exp.accountId) ?? fallbackAccId;
              const mappedTags = (Array.isArray(exp.tagIds) ? exp.tagIds : [])
                .map((tid) => tagIdMap.get(tid) ?? (SAFE_ID_RE.test(tid) ? tid : ''))
                .filter(Boolean)
                .slice(0, 10);
              const dateStr = ISO_DATE_RE.test(exp.date)
                ? exp.date
                : new Date().toISOString().slice(0, 10);
              const memoClean = exp.memo?.trim().slice(0, 120);

              const data: Record<string, unknown> = {
                ownerId: uid,
                date: dateStr,
                amount: clampAmount(exp.amount),
                description: String(exp.description).trim().slice(0, 80),
                accountId: mappedAccId,
                tagIds: mappedTags,
                expenseType: safeExpenseType(exp.expenseType),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              if (memoClean) data.memo = memoClean;
              batch.set(doc(db, 'users', uid, 'expenses', safeExpId), data);
            }
            await batch.commit();
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, rootPath);
      }
    },
    [uid, accounts, tags, expenses]
  );

  const clearAllExpenses = useCallback(async () => {
    if (!uid) throw new Error('로그인이 필요합니다.');
    try {
      for (let i = 0; i < expenses.length; i += 400) {
        const batch = writeBatch(db);
        for (const exp of expenses.slice(i, i + 400)) {
          batch.delete(doc(db, 'users', uid, 'expenses', exp.id));
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/expenses`);
    }
  }, [uid, expenses]);

  const resetToSampleData = useCallback(async () => {
    await commitSnapshotToCloud(
      {
        version: 1,
        accounts: SEED_ACCOUNTS,
        tags: SEED_TAGS,
        expenses: SEED_EXPENSES,
      },
      true
    );
  }, [commitSnapshotToCloud]);

  const exportBackupJSON = useCallback(() => {
    const snapshot: LedgerSnapshot = {
      version: 1,
      accounts,
      tags,
      expenses,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jichul_ledger_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [accounts, tags, expenses]);

  const importBackupJSON = useCallback(
    async (jsonText: string): Promise<boolean> => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<LedgerSnapshot>;
        if (
          Array.isArray(parsed.accounts) &&
          Array.isArray(parsed.tags) &&
          Array.isArray(parsed.expenses)
        ) {
          await commitSnapshotToCloud(
            {
              version: 1,
              accounts: parsed.accounts,
              tags: parsed.tags,
              expenses: parsed.expenses,
            },
            true
          );
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    [commitSnapshotToCloud]
  );

  const importLegacyBackup = useCallback(async () => {
    if (!legacyBackup) return;
    await commitSnapshotToCloud(legacyBackup, false);
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setLegacyBackup(null);
  }, [legacyBackup, commitSnapshotToCloud]);

  const dismissLegacyBackup = useCallback(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setLegacyBackup(null);
  }, []);

  return {
    accounts,
    tags,
    expenses,
    loading,
    legacyBackup,
    addExpense,
    addExpensesBatch,
    updateExpense,
    deleteExpense,
    addAccount,
    updateAccount,
    deleteAccount,
    addTag,
    updateTag,
    deleteTag,
    clearAllExpenses,
    resetToSampleData,
    exportBackupJSON,
    importBackupJSON,
    importLegacyBackup,
    dismissLegacyBackup,
  };
}

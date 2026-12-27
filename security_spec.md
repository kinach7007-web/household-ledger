# Security Specification: 지출장부 (Private Multi-User Expense Ledger)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document (`UserProfile`, `BankAccount`, `ExpenseTag`, `ExpenseItem`) lives under `/users/{userId}` and is accessible **only** when `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. **PII Isolation**: `email` is stored exclusively inside `/users/{userId}` and can never be read or listed by any other user (`allow list: if false` on `/users`).
3. **Referential Integrity**: An `ExpenseItem` cannot be created or reassigned to a non-existent `accountId`; `existsAfter(/databases/$(database)/documents/users/$(userId)/accounts/$(incoming().accountId))` enforces existence synchronously (supporting both single writes and atomic `writeBatch` imports).
4. **Amount Integrity**: `amount` must be an integer `>= 1` and `<= 100000000000`. Negative amounts, zero, strings, floats, and NaN are rejected.
5. **Immutable Identity & Creation Timestamps**: `uid` / `ownerId` and `createdAt` can never be mutated after creation. `createdAt` and `updatedAt` must strictly equal `request.time`.
6. **Bounded Arrays & Strings**: Every string has an explicit `.size()` bound. `tagIds` is bounded to `size() <= 10` with type and ID-pattern checks on `tagIds[0]` when non-empty.
7. **Zero Shadow Fields**: `create` enforces `hasAll` + `hasOnly`; `update` enforces `affectedKeys().hasOnly(...)` per action branch and wraps every update with `isValid[Entity](incoming())`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read/write**: Reading `/users/u1/expenses` with `auth: null`.
2. **Unverified email write**: Creating `/users/u1/expenses/e1` with `auth: { uid: 'u1', token: { email: 'a@b.com', email_verified: false } }`.
3. **Cross-tenant read**: User `u2` reading `/users/u1/accounts/a1`.
4. **Cross-tenant list scraping**: User `u2` listing `/users/u1/expenses` or anyone listing `/users`.
5. **Identity spoofing on create**: User `u1` creating `/users/u1/expenses/e1` with `ownerId: 'u2'`.
6. **Email spoofing on profile create**: User `u1` creating `/users/u1` with `email: 'other@example.com'` not matching `request.auth.token.email`.
7. **Shadow field injection**: Adding `isAdmin: true` or `role: 'owner'` to `/users/u1` or `/users/u1/expenses/e1`.
8. **Negative / zero / string amount poisoning**: Creating an expense with `amount: -5000`, `amount: 0`, or `amount: "1000"`.
9. **Float amount poisoning**: Creating an expense with `amount: 100.5`.
10. **ID poisoning**: Creating `/users/u1/expenses/` with an ID containing spaces/symbols or exceeding 128 characters.
11. **Orphaned expense record**: Creating an expense referencing `accountId: 'non_existent_account'`.
12. **Immutable field / timestamp tampering**: Updating `createdAt`, `ownerId`, or setting `updatedAt` to a client-supplied past timestamp instead of `request.time`.

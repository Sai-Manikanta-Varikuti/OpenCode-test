# OpenCode-test

Knowledge folder store (work item QAK01-1).

## What it does

The folder store holds Knowledge folder records and guarantees that two folders
under the same parent cannot have names that differ only by letter case
(acceptance criteria 1.4, 1.5 and 1.10):

- Uniqueness is **case-insensitive** and scoped to siblings — folders sharing the
  same `parentId` (`null` for top-level folders).
- A rename changes only `name` and `updatedAt`; `id`, `parentId`, `contents` and
  `createdAt` are left untouched.
- There is no version check: a later rename of the same folder wins, and the
  record is updated in place, so overlapping renames never duplicate or lose a
  record.

The other rename rules (non-empty after trimming, at most 100 characters, editor
permission) belong to the folder service, not this store.

## Run the tests

Requires Node.js 22.18 or newer (runs TypeScript directly via type stripping).

```sh
node --test
```

## Type-check (optional)

```sh
npx tsc --noEmit
```

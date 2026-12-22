import type { UserIdentity } from '@/features/auth/types';

import type { ISqliteDatabase } from './types';

export const LOCAL_DATA_OWNER_ID_KEY = 'local_data_owner_id';
export const LOCAL_DATA_OWNER_EMAIL_KEY = 'local_data_owner_email';

export interface LocalDataOwnerInfo {
  ownerId: string;
  ownerEmail: string | null;
}

export type ResolvedLocalDataOwner =
  | { status: 'empty' }
  | { status: 'known'; ownerId: string; ownerEmail: string | null }
  | { status: 'unknown' };

interface SyncMetaValueRow {
  value: string;
}

interface CountRow {
  count: number;
}

interface DistinctOwnerRow {
  owner_user_id: string;
}

export async function getLocalDataOwner(
  db: ISqliteDatabase
): Promise<LocalDataOwnerInfo | null> {
  const [idRow, emailRow] = await Promise.all([
    db.getFirstAsync<SyncMetaValueRow>(
      'SELECT value FROM sync_meta WHERE key = ?',
      [LOCAL_DATA_OWNER_ID_KEY]
    ),
    db.getFirstAsync<SyncMetaValueRow>(
      'SELECT value FROM sync_meta WHERE key = ?',
      [LOCAL_DATA_OWNER_EMAIL_KEY]
    ),
  ]);

  const ownerId = idRow?.value?.trim();
  if (!ownerId) {
    return null;
  }

  const rawEmail = emailRow?.value?.trim();
  return {
    ownerId,
    ownerEmail: rawEmail ? rawEmail : null,
  };
}

export async function setLocalDataOwner(
  db: ISqliteDatabase,
  ownerId: string,
  ownerEmail: string
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
    [LOCAL_DATA_OWNER_ID_KEY, ownerId, now]
  );
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
    [LOCAL_DATA_OWNER_EMAIL_KEY, ownerEmail, now]
  );
}

export async function resolveLocalDataOwner(
  db: ISqliteDatabase,
  secureUser?: UserIdentity | null
): Promise<ResolvedLocalDataOwner> {
  const existingOwner = await getLocalDataOwner(db);
  if (existingOwner) {
    return {
      status: 'known',
      ownerId: existingOwner.ownerId,
      ownerEmail: existingOwner.ownerEmail,
    };
  }

  const [customersRow, productsRow, ordersRow] = await Promise.all([
    db.getFirstAsync<CountRow>('SELECT COUNT(*) AS count FROM customers'),
    db.getFirstAsync<CountRow>('SELECT COUNT(*) AS count FROM products'),
    db.getFirstAsync<CountRow>('SELECT COUNT(*) AS count FROM orders'),
  ]);

  const totalRows =
    (customersRow?.count ?? 0) +
    (productsRow?.count ?? 0) +
    (ordersRow?.count ?? 0);

  if (totalRows === 0) {
    return { status: 'empty' };
  }

  // Legacy migration: local rows exist without local_data_owner_id in sync_meta.
  if (secureUser) {
    await setLocalDataOwner(db, secureUser.id, secureUser.email);
    await db.runAsync(
      'UPDATE orders SET owner_user_id = ? WHERE owner_user_id IS NULL',
      [secureUser.id]
    );
    return {
      status: 'known',
      ownerId: secureUser.id,
      ownerEmail: secureUser.email,
    };
  }

  const [distinctRows, nullOwnerRow] = await Promise.all([
    db.getAllAsync<DistinctOwnerRow>(
      'SELECT DISTINCT owner_user_id FROM orders WHERE owner_user_id IS NOT NULL'
    ),
    db.getFirstAsync<CountRow>(
      'SELECT COUNT(*) AS count FROM orders WHERE owner_user_id IS NULL'
    ),
  ]);

  const nonEmptyOwnerIds = Array.from(
    new Set(
      distinctRows
        .map((row) => row.owner_user_id?.trim())
        .filter((id): id is string => Boolean(id))
    )
  );

  if ((nullOwnerRow?.count ?? 0) === 0 && nonEmptyOwnerIds.length === 1) {
    const inferredOwnerId = nonEmptyOwnerIds[0];
    await setLocalDataOwner(db, inferredOwnerId, '');
    return {
      status: 'known',
      ownerId: inferredOwnerId,
      ownerEmail: null,
    };
  }

  return { status: 'unknown' };
}

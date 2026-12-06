import {index, integer, sqliteTable, text} from 'drizzle-orm/sqlite-core';

export const productNameOverrides = sqliteTable('product_name_overrides', {
  productId: text('product_id').primaryKey().notNull(),
  displayName: text('display_name').notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
});

// Active revisions survive restoration so a stale tab cannot delete or restore
// a later incarnation. Purged rows retain only identity and revision.
export const productTrash = sqliteTable('product_trash', {
  productId: text('product_id').primaryKey().notNull(),
  state: text('state').notNull(),
  revision: integer('revision').notNull().default(1),
  deletedAt: text('deleted_at'),
  expiresAt: text('expires_at'),
}, table => [index('product_trash_expiry_idx').on(table.state, table.expiresAt)]);

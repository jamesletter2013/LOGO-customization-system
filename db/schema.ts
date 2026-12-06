import {integer, sqliteTable, text} from 'drizzle-orm/sqlite-core';

export const productNameOverrides = sqliteTable('product_name_overrides', {
  productId: text('product_id').primaryKey().notNull(),
  displayName: text('display_name').notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
});

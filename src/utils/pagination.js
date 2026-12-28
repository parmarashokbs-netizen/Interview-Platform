import { z } from 'zod';
import { PAGE_SIZE } from '../constants.js';

// A cursor holds the last item's time and ID. The time stays text, to keep Postgres's microseconds.
const cursor = z
  .string()
  .max(200)
  .transform((value) => Buffer.from(value, 'base64url').toString().split('|'))
  .pipe(z.tuple([z.iso.datetime({ offset: true, precision: 6 }), z.guid()], 'is not valid'));

export const pageSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE.max).default(PAGE_SIZE.default),
  cursor: cursor.optional(),
});

/** SQL for the time half of a cursor. */
export const cursorTime = (column) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time`;

/** Give it one row more than `limit`, so it knows whether there is a next page. */
export function toPage(rows, limit, format) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items: items.map(format),
    nextCursor:
      rows.length > limit ? Buffer.from(`${last.cursor_time}|${last.id}`).toString('base64url') : null,
  };
}

// Day boundaries for the daily-reset logic. Reuses the shared UTC+8 day helper from
// game/fishing so the store and the fishing module agree on what "today" is.
import { cstDayString } from '../../game/fishing';

/** YYYY-MM-DD in UTC+8 for "now". */
export function todayCST(): string {
  return cstDayString(new Date());
}

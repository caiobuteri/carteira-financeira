import { decodeOpaqueCursor, encodeOpaqueCursor } from '../../../shared/application/opaque-cursor.js';
import type { NotificationPosition } from './ports.js';

const PREFIX = 'n';
const PATTERN = /^(\d{1,15}):([0-9a-f-]{36})$/;

export function encodeNotificationCursor(position: NotificationPosition): string {
  return encodeOpaqueCursor(PREFIX, `${position.createdAt.getTime()}:${position.id}`);
}

export function decodeNotificationCursor(cursor: string): NotificationPosition {
  const [, millis, id] = decodeOpaqueCursor(PREFIX, cursor, PATTERN);
  return { createdAt: new Date(Number(millis)), id: id as string };
}

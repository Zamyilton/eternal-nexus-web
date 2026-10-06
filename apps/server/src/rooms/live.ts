// How changes made outside a Legend's room reach it (owner tools): rooms
// register a listener while they're open.

import type { ClassId, ProgressDoc } from "@eternal-nexus/shared";

export type ClassChangeListener = (uid: string, classId: ClassId, progress: ProgressDoc) => void;

export const classChangeListeners = new Set<ClassChangeListener>();

/** A Legend's progress changed outside their room's own requests (daily-mission XP and level-ups). */
export type ProgressListener = (uid: string, progress: ProgressDoc) => void;

export const progressListeners = new Set<ProgressListener>();

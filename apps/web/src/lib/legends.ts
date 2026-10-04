"use client";

import { doc, getDoc, onSnapshot, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import {
  COLLECTIONS,
  defaultProgress,
  isClassId,
  nameKey,
  normalizeProgress,
  parseAppearance,
  type AppearanceRecipe,
  type ClassId,
  type LegendDoc,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { firestore } from "./firebase";

export interface Legend {
  uid: string;
  name: string;
  classId: ClassId;
  appearance: AppearanceRecipe;
}

export async function fetchLegend(uid: string): Promise<Legend | null> {
  const snap = await getDoc(doc(firestore(), COLLECTIONS.legends, uid));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<LegendDoc>;
  const appearance = parseAppearance(data.appearance);
  if (typeof data.name !== "string" || !isClassId(data.classId) || !appearance) return null;
  return { uid, name: data.name, classId: data.classId, appearance };
}

/**
 * Live progress (level, rank, Nexium, skills, inventory). Only the game server
 * writes it; until it exists, a new Legend's defaults apply. Returns an unsubscribe.
 */
export function watchProgress(uid: string, onChange: (p: ProgressDoc) => void): () => void {
  return onSnapshot(
    doc(firestore(), COLLECTIONS.progress, uid),
    (snap) => {
      // "Not in the offline cache" isn't an answer; wait for the server's.
      if (!snap.exists() && snap.metadata.fromCache) return;
      onChange(snap.exists() ? normalizeProgress(snap.data()) : defaultProgress());
    },
    // e.g. rules not deployed yet: keep showing what the game server sent.
    (err) => console.warn("Couldn't read progress from Firestore:", err.message),
  );
}

export async function isNameAvailable(name: string): Promise<boolean> {
  const snap = await getDoc(doc(firestore(), COLLECTIONS.names, nameKey(name)));
  return !snap.exists();
}

/** Creates the Legend and reserves its name atomically. Rules reject taken names. */
export async function createLegend(uid: string, name: string, classId: ClassId, appearance: AppearanceRecipe) {
  const db = firestore();
  const batch = writeBatch(db);
  batch.set(doc(db, COLLECTIONS.names, nameKey(name)), { uid });
  batch.set(doc(db, COLLECTIONS.legends, uid), {
    uid,
    name,
    classId,
    race: "human",
    appearance,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function updateAppearance(uid: string, appearance: AppearanceRecipe) {
  await updateDoc(doc(firestore(), COLLECTIONS.legends, uid), {
    appearance,
    updatedAt: serverTimestamp(),
  });
}

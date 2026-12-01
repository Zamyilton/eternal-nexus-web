"use client";

// Skill Books, Scrolls and skill cores (shared skillBooks.ts): what the Legend
// holds, and reading one (the skill is learned at once if they meet its
// requirements, canon), selling it to the Grand Library, or giving a book to
// a friend. The game server checks and writes everything.

import { useState } from "react";
import { SKILLS, bookName, bookRarity, bookSellPrice, isBoundBook, learnBlock, type ClassId, type ProgressDoc } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import type { SocialClient } from "@/lib/social";
import { playRareFind } from "@/lib/sound";
import { Panel } from "./HubUi";
import { GiveItem } from "./Nexium";

export function hasBooks(progress: ProgressDoc): boolean {
  return Object.keys(progress.books ?? {}).length > 0;
}

export function BooksPanel({
  hub,
  social,
  classId,
  progress,
  online,
  onClose,
}: {
  hub: HubConnection | null;
  social: SocialClient | null;
  classId: ClassId;
  progress: ProgressDoc;
  online: boolean;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  const books = Object.entries(progress.books ?? {}).filter(([id, n]) => SKILLS[id] && n > 0);

  const act = async (id: string, what: "read" | "sell") => {
    if (!hub) return;
    setBusy(id);
    setNote(null);
    const res = what === "read" ? await hub.readBook(id) : await hub.sellBook(id);
    setBusy(null);
    if (res.ok) {
      if (what === "read") playRareFind(bookRarity(SKILLS[id]!) === "legendary" ? 3 : 2);
      setNote({ ok: true, text: res.note ?? "Done." });
    } else setNote({ ok: false, text: res.error });
  };

  return (
    <Panel title="Skill Books & Scrolls" kicker="Read, sell or give" onClose={onClose}>
      <p className="muted small">
        Found in chests and on bosses. Read one to learn its skill at once, if you meet its class and rank requirements. Another class&apos;s
        book is rejected by your mana circuit: sell it to the Grand Library or give it to a friend. Skill cores, torn from strong monsters, are
        bound to you.
      </p>
      {books.length === 0 ? (
        <p className="muted small">You carry no books yet. Open chests and fell bosses in Terra and the wilds.</p>
      ) : (
        <ul className="books">
          {books.map(([id, n]) => {
            const skill = SKILLS[id]!;
            const block = learnBlock(skill, classId, progress, "book");
            const rarity = bookRarity(skill);
            const bound = isBoundBook(id);
            return (
              <li key={id} className={`book rarity-${rarity}`}>
                <div className="book-head">
                  <b>{bookName(id)}</b>
                  <span className="muted small">
                    {" "}
                    · {rarity}
                    {n > 1 ? ` · ×${n}` : ""}
                    {bound ? " · bound" : ""}
                  </span>
                </div>
                <p className="muted small">{skill.description}</p>
                {block && <p className="small">{block}</p>}
                <div className="book-actions">
                  <button type="button" className="btn btn-small btn-gold" disabled={!online || busy !== null || block !== null} onClick={() => void act(id, "read")}>
                    {busy === id ? "…" : skill.rare === "core" ? "Absorb" : "Read"}
                  </button>
                  <button type="button" className="btn btn-small" disabled={!online || busy !== null} onClick={() => void act(id, "sell")}>
                    Sell · {bookSellPrice(id).toLocaleString()} Nexium
                  </button>
                  {!bound && (
                    <button type="button" className="btn btn-small btn-ghost" disabled={!online} onClick={() => setGiving(giving === id ? null : id)}>
                      Give
                    </button>
                  )}
                </div>
                {giving === id && <GiveItem social={social} item={`book:${id}`} have={n} onDone={() => setGiving(null)} />}
              </li>
            );
          })}
        </ul>
      )}
      {note && <p className={note.ok ? "muted small" : "error small"}>{note.text}</p>}
    </Panel>
  );
}

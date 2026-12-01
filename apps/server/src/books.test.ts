// Canon Skill Books & Scrolls, monster skill cores, Legendary Skills and First Blood.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BOOK_MAX_STACK,
  DEFAULT_APPEARANCE,
  NPC_LIST,
  RARE_SKILL_LIST,
  SKILL_COMBAT,
  SKILLS,
  bookSellPrice,
  canBeBook,
  defaultProgress,
  isBoundBook,
  legendaryFor,
  normalizeProgress,
  rollSkillDrop,
  skillForClass,
  skillsTaughtBy,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { setServices } from "./services";
import { addLoot } from "./economy/growth";
import { bossDown, readBookRule, sellBookRule } from "./economy/books";
import { giftRule } from "./economy/transfers";
import { learnSkill } from "./economy/rules";

test("rare skills fight, are class-locked, and no trainer teaches or sells them", () => {
  assert.equal(RARE_SKILL_LIST.filter((s) => s.kind === "legendary").length, 6);
  for (const r of RARE_SKILL_LIST) {
    assert.ok(SKILL_COMBAT[r.id], `${r.id} fights`);
    assert.equal(SKILLS[r.id]?.classId, r.classId);
    assert.equal(SKILLS[r.id]?.rare, r.kind);
    assert.equal(canBeBook(SKILLS[r.id]), false, "never a book");
  }
  for (const npc of NPC_LIST) assert.equal(skillsTaughtBy(npc.id).some((s) => s.rare), false);
  const rich = { ...defaultProgress(), nexium: 1_000_000, level: 99, martialRank: 10 as const };
  assert.equal(learnSkill(rich, "mage", "sovereigns-requiem").ok, false, "Legendary Skills can't be bought");
  assert.equal(learnSkill(rich, "swordsman", "gravebreaker").ok, false, "cores can't be bought");
  assert.equal(legendaryFor("lich-sovereign", "merchant")?.id, "deathless-wager");
});

test("books and cores drop by tier and class; Luck helps", () => {
  const zero = () => 0;
  // Deep enough for a core: a guaranteed roll gives the Legend's own class's core.
  const core = rollSkillDrop("boss", 50, "swordsman", 0, zero)!;
  assert.equal(SKILLS[core]?.rare, "core");
  assert.equal(SKILLS[core]?.classId, "swordsman");
  // Too shallow for any core: a book for their own class.
  const book = rollSkillDrop("chest", 1, "mage", 0, zero)!;
  assert.ok(canBeBook(SKILLS[book]) && skillForClass(SKILLS[book]!, "mage"), book);
  // Ordinary kills never drop books.
  assert.equal(rollSkillDrop("kill", 1, "mage", 1, zero), null);
  // Roughly 6% of chests (with no Luck), more with Luck.
  let seed = 7;
  const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const rate = (luck: number) => {
    let n = 0;
    for (let i = 0; i < 20000; i++) if (rollSkillDrop("chest", 5, "merchant", luck, rng)) n++;
    return n / 20000;
  };
  const base = rate(0);
  assert.ok(base > 0.045 && base < 0.075, `chest book rate ${base}`);
  assert.ok(rate(1) > base * 1.3, "Luck raises it");
});

test("reading a book teaches its skill; another class's is rejected and kept; the Library buys books", () => {
  const swordBook = Object.values(SKILLS).find((s) => canBeBook(s) && s.classId === "swordsman" && !s.level && !s.rank && !s.requires && !s.subclass && !s.branch)!;
  const mageBook = Object.values(SKILLS).find((s) => canBeBook(s) && s.classId === "mage" && !s.element)!;
  const p = { ...defaultProgress(), books: { [swordBook.id]: 1, [mageBook.id]: 2 } };
  const read = readBookRule(swordBook.id, "swordsman")(p);
  assert.ok(read.ok);
  assert.ok(read.progress.skills.includes(swordBook.id));
  assert.equal(read.progress.books?.[swordBook.id], undefined);
  const wrong = readBookRule(mageBook.id, "swordsman")(p);
  assert.equal(wrong.ok, false);
  assert.match((wrong as { error: string }).error, /mana circuit/);
  const sold = sellBookRule(mageBook.id)(p);
  assert.ok(sold.ok);
  assert.equal(sold.progress.nexium, p.nexium + bookSellPrice(mageBook.id));
  assert.equal(sold.progress.books?.[mageBook.id], 1);
  // Banked from a run; past the stack, sold at the Library's price.
  const q = defaultProgress();
  const extra = addLoot(q, [{ kind: "book", skill: mageBook.id, count: BOOK_MAX_STACK + 1 }]);
  assert.equal(q.books?.[mageBook.id], BOOK_MAX_STACK);
  assert.equal(extra, bookSellPrice(mageBook.id));
  // Saved and loaded intact; junk dropped.
  const back = normalizeProgress({ ...q, books: { ...q.books, nope: 3, "veilsunder": 1 } });
  assert.deepEqual(back.books, { [mageBook.id]: BOOK_MAX_STACK });
});

test("books can be given to a friend; skill cores are bound", () => {
  const book = Object.values(SKILLS).find((s) => canBeBook(s) && s.classId === "merchant")!;
  assert.equal(isBoundBook(book.id), false);
  assert.equal(isBoundBook("gravebreaker"), true);
  const from = { ...defaultProgress(), checkpointFloor: 10, nexium: 5000, books: { [book.id]: 1 } };
  const to = defaultProgress();
  const out = giftRule({ id: "g1", toName: "Friend", amount: 250, item: { id: `book:${book.id}`, count: 1 } }, Date.now())(from, to);
  assert.ok(out.ok);
  assert.equal(out.from.books, undefined);
  assert.equal(out.to.books?.[book.id], 1);
  assert.equal(out.from.nexium, 4750);
});

test("a legendary boss's first fall: First Blood for all present, one Legendary Skill for the killing blow, never again", async () => {
  const mem = memoryServices();
  setServices(mem);
  for (const [uid, name, classId] of [["a", "Ada", "mage"], ["b", "Bo", "swordsman"]] as const) {
    mem.legends.set(uid, { name, classId, appearance: DEFAULT_APPEARANCE });
    mem.progress.set(uid, { ...defaultProgress(), grants: { initialSpawn: true } });
  }
  const a = { uid: "a", name: "Ada", classId: "mage" as const };
  const b = { uid: "b", name: "Bo", classId: "swordsman" as const };
  const first = await bossDown("lich-sovereign", a, [a, b]);
  assert.equal(first.firstBlood, true);
  assert.equal(first.legendary?.skill, "sovereigns-requiem");
  assert.ok(mem.progress.get("a")!.skills.includes("sovereigns-requiem"));
  assert.deepEqual(mem.progress.get("b")!.firstBlood, ["lich-sovereign"]);
  // The same boss again: no second First Blood, and the mage's Legendary Skill is held already.
  const again = await bossDown("lich-sovereign", { ...b, uid: "b" }, [b]);
  assert.equal(again.firstBlood, false);
  // The swordsman's one is still unclaimed, so Bo's killing blow wins it.
  assert.equal(again.legendary?.skill, "crown-of-ending");
  const third = await bossDown("lich-sovereign", b, [b]);
  assert.equal(third.legendary, undefined);
  // Not a legendary-tier boss: First Blood only.
  const warden = await bossDown("warden", a, [a]);
  assert.equal(warden.firstBlood, true);
  assert.equal(warden.legendary, undefined);
  assert.equal((await mem.store.loadFirsts()).length, 4);
});

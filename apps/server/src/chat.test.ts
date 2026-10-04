import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_MAX_LENGTH } from "@eternal-nexus/shared";
import { filterChat } from "./chat/filter";

const say = (t: string) => {
  const r = filterChat(t);
  return r.ok ? r.text : `ERR:${r.error}`;
};

test("ordinary chat passes untouched", () => {
  for (const t of [
    "hello everyone!",
    "Who wants to clear floor 10 with me?",
    "I bought a health potion for 25 Nexium",
    "that was a classic assassin move",
    "Scunthorpe and Sussex",
    "how far, my guy? I dey come",
    "e.g. the Mage Tower is east",
    "Bob the builder",
    "brb 5 mins",
  ]) {
    assert.equal(say(t), t, t);
  }
});

test("blocked words become asterisks, including disguised ones", () => {
  assert.equal(say("what the fuck"), "what the ****");
  assert.equal(say("FUCKING hell"), "******* hell");
  assert.equal(say("you motherfucker"), "you ************");
  assert.equal(say("sh1t happens"), "**** happens");
  assert.equal(say("fuuuuuck"), "********");
  assert.equal(say("f u c k this"), "* * * * this");
  assert.equal(say("you are an @ss"), "you are an ***");
  assert.equal(say("dat ashawo"), "dat ******");
  assert.equal(say("your papa!"), "**** ****!");
  assert.equal(say("werey dey disturb"), "***** dey disturb");
});

test("off-platform contact bait is hidden", () => {
  assert.equal(say("add me on whatsapp"), "add me on ********");
  assert.equal(say("DM me for free nexium"), "** ** for **** ******");
});

test("links are refused", () => {
  for (const t of [
    "go to https://evil.example",
    "www.freestuff.com",
    "visit scam.com now",
    "join discord.gg/abc",
    "t.me/robux",
    "site dot com",
    "bit.ly/xyz",
  ]) {
    const r = filterChat(t);
    assert.equal(r.ok, false, t);
  }
});

test("emails and phone numbers are masked", () => {
  assert.equal(say("mail me at ada@example.com"), "mail me at [email hidden]");
  assert.equal(say("ada (at) gmail dot com"), "[email hidden]");
  assert.equal(say("call 08031234567"), "call [number hidden]");
  assert.equal(say("sh!t"), "****");
  assert.equal(say("+234 803 123 4567 ok"), "[number hidden] ok");
  assert.equal(say("0803-123-4567"), "[number hidden]");
  // Short numbers are fine.
  assert.equal(say("I reached floor 14 with 2500 Nexium"), "I reached floor 14 with 2500 Nexium");
});

test("length limit, empty and invisible characters", () => {
  assert.equal(filterChat("a".repeat(CHAT_MAX_LENGTH)).ok, true);
  assert.equal(filterChat("a".repeat(CHAT_MAX_LENGTH + 1)).ok, false);
  assert.equal(filterChat("   ").ok, false);
  assert.equal(filterChat(42).ok, false);
  // Zero-width characters can't glue or split words invisibly.
  assert.equal(say("hi\u200Bthere"), "hi there");
  assert.equal(say("hi‮there"), "hi there");
});

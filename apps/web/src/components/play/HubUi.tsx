"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  CLASSES,
  DUNGEON_FLOORS,
  GEAR_SLOT_NAMES,
  GEAR_SLOTS,
  ITEMS,
  NPC_LIST,
  NPCS,
  SKILLS,
  PORTAL_FEE_TERRA,
  STATS,
  allowedStartFloors,
  partyStartFloors,
  tierOf,
  effectiveStats,
  getMartialRank,
  itemsSoldBy,
  marketPrice,
  maxVitals,
  skillsTaughtBy,
  type ClassId,
  type HubResponse,
  type ItemDefinition,
  type NpcId,
  type PartyView,
  type ProgressDoc,
  type StatId,
} from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { NexiumHistoryList, SendNexium } from "./Nexium";
import { NpcTalk } from "./NpcTalk";
import { useSocial } from "./Social";
import type { HubConnection, HubStatus } from "@/lib/hub";

// Aetheria's HTML overlays: the HUD, Denizen panels (training and the market),
// the bag, and the places list. Every button asks the server; nothing here
// changes Nexium, skills or inventory on its own.

/* ---------- HUD ---------- */

export function Hud({
  name,
  classId,
  progress,
  status,
  othersOnline,
}: {
  name: string;
  classId: ClassId;
  progress: ProgressDoc;
  status: HubStatus;
  othersOnline: number;
}) {
  const stats = effectiveStats(progress.stats, progress.equipped);
  const vitals = maxVitals(stats);
  const rank = getMartialRank(progress.martialRank);
  return (
    <div className="hud-plate">
      <div className="hud-name">{name}</div>
      <div className="hud-line">
        Human · {CLASSES[classId].name} · Level {progress.level}
      </div>
      <div className="hud-line">{rank?.name ?? "Novice Channeler"}</div>
      {/* Aetheria's capital is a Safe Zone, so HP and mana stay full here. */}
      <Bar label="HP" value={vitals.hp} max={vitals.hp} kind="hp" />
      <Bar label="Mana" value={vitals.mana} max={vitals.mana} kind="mana" />
      <div className="hud-nexium" title="Nexium">
        <span aria-hidden="true">◈</span> {progress.nexium.toLocaleString()} Nexium
      </div>
      <ConnectionLine status={status} othersOnline={othersOnline} />
    </div>
  );
}

function Bar({ label, value, max, kind }: { label: string; value: number; max: number; kind: "hp" | "mana" }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className={`hud-bar hud-bar-${kind}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span className="hud-bar-label">{label}</span>
      <span className="hud-bar-track">
        <span className="hud-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="hud-bar-value">
        {value} / {max}
      </span>
    </div>
  );
}

function ConnectionLine({ status, othersOnline }: { status: HubStatus; othersOnline: number }) {
  let text: string;
  let tone: "ok" | "wait" | "off";
  switch (status.kind) {
    case "online":
      tone = "ok";
      text =
        othersOnline === 0
          ? "Online · no other Legends here yet"
          : `Online · ${othersOnline} other Legend${othersOnline === 1 ? "" : "s"} here`;
      break;
    case "connecting":
      tone = "wait";
      text = status.slow ? "Waking the Aetheria server… (up to a minute)" : "Connecting to Aetheria…";
      break;
    case "reconnecting":
      tone = "wait";
      text = "Connection lost · reconnecting…";
      break;
    case "error":
      tone = "off";
      text = status.message;
      break;
    case "unconfigured":
      tone = "off";
      text = "Offline · the game server isn't set up yet";
      break;
  }
  return (
    <div className={`hud-conn hud-conn-${tone}`} role="status">
      <span className="hud-conn-dot" aria-hidden="true" /> {text}
    </div>
  );
}

/* ---------- Shared panel shell ---------- */

export function Panel({ title, kicker, onClose, children }: { title: string; kicker?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="hub-panel" role="dialog" aria-label={title}>
      <div className="hub-panel-head">
        <div>
          {kicker && <div className="kicker">{kicker}</div>}
          <h2>{title}</h2>
        </div>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="hub-panel-body">{children}</div>
    </div>
  );
}

/** Runs a server request and keeps its message for display. */
function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (key: string, doIt: () => Promise<HubResponse>, success: string) => {
    setBusy(key);
    setMessage(null);
    const res = await doIt();
    setBusy(null);
    setMessage(res.ok ? { ok: true, text: success } : { ok: false, text: res.error });
  };
  return { busy, message, run };
}

function Message({ message }: { message: { ok: boolean; text: string } | null }) {
  if (!message) return null;
  return (
    <p className={`hub-msg ${message.ok ? "hub-msg-ok" : "hub-msg-err"}`} role="status">
      {message.text}
    </p>
  );
}

function bonusText(item: ItemDefinition): string {
  if (item.kind === "potion") {
    const parts = [item.restores.hp && `+${item.restores.hp} HP`, item.restores.mana && `+${item.restores.mana} Mana`].filter(Boolean);
    return `Restores ${parts.join(", ")}`;
  }
  return Object.entries(item.bonus)
    .map(([stat, n]) => `+${n} ${STATS[stat as StatId].name}`)
    .join(", ");
}

/* ---------- Denizen panel (trainer or market) ---------- */

export function NpcPanel({
  npcId,
  classId,
  progress,
  hub,
  online,
  onClose,
}: {
  npcId: NpcId;
  classId: ClassId;
  progress: ProgressDoc;
  hub: HubConnection | null;
  online: boolean;
  onClose: () => void;
}) {
  const npc = NPCS[npcId];
  const { busy, message, run } = useAction();
  const offline = !hub || !online;
  const [tab, setTab] = useState<"talk" | "trade">("talk");
  useEffect(() => setTab("talk"), [npcId]);
  const tradeLabel = npc.role === "trainer" ? "Train" : "Wares";

  return (
    <Panel title={npc.name} kicker={npc.title} onClose={onClose}>
      <div className="npc-tabs" role="tablist" aria-label={`${npc.name}: talk or ${tradeLabel.toLowerCase()}`}>
        {(["talk", "trade"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`chat-tab${tab === t ? " is-on" : ""}`}
            onClick={() => setTab(t)}
          >
            {t === "talk" ? "Talk" : tradeLabel}
          </button>
        ))}
      </div>
      {tab === "talk" ? (
        <NpcTalk npcId={npcId} hub={hub} online={online} />
      ) : (
        <>
          <p className="muted small">{npc.intro}</p>
          {offline && <p className="hub-msg hub-msg-err">Not connected to the Aetheria server, so training and trade are closed.</p>}
          {npc.role === "trainer" ? (
            <TrainerList
              npcId={npcId}
              classId={classId}
              progress={progress}
              busy={busy}
              disabled={offline}
              onLearn={(id) => run(id, () => hub!.learn(id), `You learned ${SKILLS[id]!.name}.`)}
            />
          ) : (
            <ShopList
              progress={progress}
              npcId={npcId}
              busy={busy}
              disabled={offline}
              onBuy={(id, qty) => run(id, () => hub!.buy(id, qty), `Bought ${qty > 1 ? `${qty} × ` : ""}${ITEMS[id]!.name}.`)}
            />
          )}
          <Message message={message} />
          <p className="hub-balance">
            <span aria-hidden="true">◈</span> {progress.nexium.toLocaleString()} Nexium
          </p>
        </>
      )}
    </Panel>
  );
}

function TrainerList({
  npcId,
  classId,
  progress,
  busy,
  disabled,
  onLearn,
}: {
  npcId: NpcId;
  classId: ClassId;
  progress: ProgressDoc;
  busy: string | null;
  disabled: boolean;
  onLearn: (skillId: string) => void;
}) {
  const skills = skillsTaughtBy(npcId);
  const forClass = skills[0]?.classId;
  const matches = forClass === classId;
  return (
    <>
      {!matches && forClass && (
        <p className="hub-note">
          Skills are class-locked: {NPCS[npcId].name.split(" ").pop()} teaches {PLURAL[forClass]}. {PLURAL[classId]} train with{" "}
          {trainerFor(classId)}.
        </p>
      )}
      <ul className="hub-list">
        {skills.map((s) => {
          const known = progress.skills.includes(s.id);
          const afford = progress.nexium >= s.price;
          return (
            <li key={s.id} className="hub-row">
              <div className="hub-row-main">
                <div className="hub-row-name">{s.name}</div>
                <div className="hub-row-desc">{s.description}</div>
                <div className="hub-row-meta">
                  {s.manaCost} mana · {CLASSES[s.classId].name} skill
                </div>
              </div>
              <div className="hub-row-buy">
                <span className="hub-price">◈ {s.price}</span>
                <button
                  type="button"
                  className="btn btn-small btn-gold"
                  disabled={disabled || known || !matches || !afford || busy !== null}
                  onClick={() => onLearn(s.id)}
                >
                  {known ? "Learned" : busy === s.id ? "Training…" : !matches ? "Class-locked" : afford ? "Learn" : "Too costly"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const PLURAL: Record<ClassId, string> = { swordsman: "Swordsmen", mage: "Mages", merchant: "Merchants" };

function trainerFor(classId: ClassId): string {
  const npc = NPC_LIST.find((n) => n.role === "trainer" && skillsTaughtBy(n.id)[0]?.classId === classId);
  return npc ? `${npc.name} (${npc.title})` : "another trainer";
}

function ShopList({
  progress,
  npcId,
  busy,
  disabled,
  onBuy,
}: {
  progress: ProgressDoc;
  npcId: NpcId;
  busy: string | null;
  disabled: boolean;
  onBuy: (itemId: string, quantity: number) => void;
}) {
  const stats = effectiveStats(progress.stats, progress.equipped);
  return (
    <ul className="hub-list">
      {itemsSoldBy(npcId).map((item) => {
        const owned = progress.inventory[item.id] ?? 0;
        const price = marketPrice(item, stats);
        const full = owned >= item.maxStack;
        return (
          <li key={item.id} className="hub-row">
            <div className="hub-row-main">
              <div className="hub-row-name">{item.name}</div>
              <div className="hub-row-desc">{item.description}</div>
              <div className="hub-row-meta">
                {bonusText(item)}
                {item.kind === "gear" ? ` · ${GEAR_SLOT_NAMES[item.slot]}` : ""}
                {owned > 0 ? ` · You have ${owned}` : ""}
              </div>
            </div>
            <div className="hub-row-buy">
              <span className="hub-price">
                ◈ {price}
                {price < item.price && <s className="muted"> {item.price}</s>}
              </span>
              <button
                type="button"
                className="btn btn-small btn-gold"
                disabled={disabled || full || progress.nexium < price || busy !== null}
                onClick={() => onBuy(item.id, 1)}
              >
                {busy === item.id
                  ? "Buying…"
                  : full
                    ? item.maxStack === 1
                      ? "Owned"
                      : "Full"
                    : progress.nexium < price
                      ? "Too costly"
                      : "Buy"}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Bag ---------- */

export function BagPanel({
  progress,
  hub,
  online,
  onClose,
  sendTo,
}: {
  progress: ProgressDoc;
  hub: HubConnection | null;
  online: boolean;
  onClose: () => void;
  /** Opened from a Legend's card: send Nexium to them. */
  sendTo?: string;
}) {
  const { busy, message, run } = useAction();
  const [sent, setSent] = useState(0);
  useEffect(() => {
    if (sendTo) document.getElementById("bag-nexium")?.scrollIntoView({ block: "start" });
  }, [sendTo]);
  const offline = !hub || !online;
  const items = Object.entries(progress.inventory)
    .map(([id, n]) => [ITEMS[id], n] as const)
    .filter((e): e is readonly [ItemDefinition, number] => Boolean(e[0]));
  const potions = items.filter(([i]) => i.kind === "potion");
  const gear = items.filter(([i]) => i.kind === "gear");

  return (
    <Panel title="Bag" kicker="Your Legend" onClose={onClose}>
      <h3 className="hub-sub">Equipped</h3>
      <ul className="hub-slots">
        {GEAR_SLOTS.map((slot) => {
          const id = progress.equipped[slot];
          return (
            <li key={slot}>
              <span className="muted">{GEAR_SLOT_NAMES[slot]}</span> {id ? ITEMS[id]?.name : "—"}
            </li>
          );
        })}
      </ul>

      <h3 className="hub-sub">Gear</h3>
      {gear.length === 0 ? (
        <p className="muted small">No gear yet. The Market Trader sells the basics.</p>
      ) : (
        <ul className="hub-list">
          {gear.map(([item]) => {
            if (item.kind !== "gear") return null;
            const on = progress.equipped[item.slot] === item.id;
            return (
              <li key={item.id} className="hub-row">
                <div className="hub-row-main">
                  <div className="hub-row-name">{item.name}</div>
                  <div className="hub-row-meta">
                    {GEAR_SLOT_NAMES[item.slot]} · {bonusText(item)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={offline || busy !== null}
                  onClick={() =>
                    run(
                      item.id,
                      () => hub!.equip(on ? { slot: item.slot, itemId: null } : { itemId: item.id }),
                      on ? `Took off ${item.name}.` : `Equipped ${item.name}.`,
                    )
                  }
                >
                  {on ? "Unequip" : "Equip"}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="hub-sub">Potions</h3>
      {potions.length === 0 ? (
        <p className="muted small">No potions. You&apos;ll want some before the Terra dungeon.</p>
      ) : (
        <ul className="hub-slots">
          {potions.map(([item, n]) => (
            <li key={item.id}>
              {item.name} × {n}
            </li>
          ))}
        </ul>
      )}

      <h3 className="hub-sub">Skills</h3>
      {progress.skills.length === 0 ? (
        <p className="muted small">No trained skills yet. Visit your class&apos;s training ground.</p>
      ) : (
        <ul className="hub-slots">
          {progress.skills.map((id) => (
            <li key={id}>{SKILLS[id]?.name ?? id}</li>
          ))}
        </ul>
      )}
      <Message message={message} />

      <h3 className="hub-sub" id="bag-nexium">
        Nexium · {progress.nexium.toLocaleString()}
      </h3>
      <p className="muted small">
        <a href="/store">Buy Nexium</a> in the store (opens the website).
      </p>
      <h3 className="hub-sub">Send Nexium</h3>
      <SendNexium social={hub?.social ?? null} preset={sendTo} onSent={() => setSent((n) => n + 1)} />
      <NexiumHistoryList social={hub?.social ?? null} version={sent + progress.nexium} />
    </Panel>
  );
}

/* ---------- Places ---------- */

export function PlacesPanel({
  hub,
  online,
  onClose,
  onArrive,
  onPortal,
}: {
  hub: HubConnection | null;
  online: boolean;
  onClose: () => void;
  onArrive: (npcId: NpcId) => void;
  /** Opens the Portal Gate (also how the 2D view reaches Terra). */
  onPortal?: () => void;
}) {
  const [busy, setBusy] = useState<NpcId | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel title="Places" kicker="Aetheria's capital" onClose={onClose}>
      <p className="muted small">Walk there, or go straight to a Denizen.</p>
      {(!hub || !online) && <p className="hub-msg hub-msg-err">Not connected to the Aetheria server.</p>}
      <ul className="hub-list">
        {onPortal && (
          <li className="hub-row">
            <div className="hub-row-main">
              <div className="hub-row-name">Portal Gate</div>
              <div className="hub-row-meta">To Planet Terra · the Architect&apos;s dungeon</div>
            </div>
            <button type="button" className="btn btn-small" onClick={onPortal}>
              Open
            </button>
          </li>
        )}
        {NPC_LIST.map((npc) => (
          <li key={npc.id} className="hub-row">
            <div className="hub-row-main">
              <div className="hub-row-name">{npc.name}</div>
              <div className="hub-row-meta">{npc.title}</div>
            </div>
            <button
              type="button"
              className="btn btn-small"
              disabled={!hub || !online || busy !== null}
              onClick={async () => {
                setBusy(npc.id);
                setError(null);
                const res = await hub!.travel(npc.id);
                setBusy(null);
                if (res.ok) onArrive(npc.id);
                else setError(res.error);
              }}
            >
              {busy === npc.id ? "Going…" : "Go"}
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
    </Panel>
  );
}

/* ---------- The Portal Gate ---------- */

export function PortalPanel({
  progress,
  online,
  onClose,
  onEnter,
  social,
  ownName,
}: {
  progress: ProgressDoc;
  online: boolean;
  onClose: () => void;
  onEnter: (start: number) => void;
  /** Party runs: the leader takes everyone in Aetheria through together. */
  social?: SocialClient | null;
  ownName?: string;
}) {
  useSocial(social ?? null);
  const party = social?.state.party ?? null;
  if (party && party.members.length > 1 && social) {
    return (
      <PartyPortal
        party={party}
        social={social}
        ownName={ownName ?? ""}
        progress={progress}
        online={online}
        onClose={onClose}
        onEnter={onEnter}
      />
    );
  }
  const starts = allowedStartFloors(progress.checkpointFloor);
  const deepest = starts.at(-1)!;
  const others = starts.filter((f) => f !== 1 && f !== deepest);
  const fee = PORTAL_FEE_TERRA;
  const potions = (progress.inventory["health-potion"] ?? 0) + (progress.inventory["mana-potion"] ?? 0);
  return (
    <Panel title="Portal Gate" kicker="To Planet Terra" onClose={onClose}>
      <p>
        Beyond the veil lies Terra and the Architect&apos;s dungeon: {DUNGEON_FLOORS} floors, a guardian every ten. The crossing costs{" "}
        <strong>{fee} Nexium</strong>
        {progress.nexium < fee ? " (waived: you can't pay it yet)" : ""}.
      </p>
      <ul className="portal-rules">
        <li>Nexium from monsters, chests and cleared floors is held as uncollected.</li>
        <li>Fall, and you lose what you haven&apos;t banked.</li>
        <li>Bank it by returning from a cleared floor, or by reaching a checkpoint: every tenth floor, each guarded by a boss.</li>
      </ul>
      <p className="muted small">
        {potions > 0
          ? `You carry ${progress.inventory["health-potion"] ?? 0} health and ${progress.inventory["mana-potion"] ?? 0} mana potions.`
          : "You carry no potions. The Market sells them."}
      </p>
      {!online && <p className="hub-msg hub-msg-err">Not connected to the game server.</p>}
      <div className="portal-starts">
        {[deepest, ...(deepest === 1 ? [] : [1])].map((f) => (
          <button key={f} type="button" className={`btn ${f === deepest ? "btn-gold" : ""}`} disabled={!online} onClick={() => onEnter(f)}>
            {f === 1 ? "Enter at floor 1" : `Resume at floor ${f} (checkpoint · ${tierOf(f)})`}
          </button>
        ))}
      </div>
      {others.length > 0 && (
        <div className="portal-others">
          <span className="muted small">Or start at an earlier checkpoint:</span>
          {others.map((f) => (
            <button key={f} type="button" className="btn btn-small" disabled={!online} onClick={() => onEnter(f)}>
              Floor {f}
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}

/** The Portal Gate for a Legend in a party: the leader leads everyone in Aetheria through; others can still go alone. */
function PartyPortal({
  party,
  social,
  ownName,
  progress,
  online,
  onClose,
  onEnter,
}: {
  party: PartyView;
  social: SocialClient;
  ownName: string;
  progress: ProgressDoc;
  online: boolean;
  onClose: () => void;
  onEnter: (start: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const travellers = party.members.filter((m) => m.location === "aetheria");
  const staying = party.members.filter((m) => m.location !== "aetheria");
  const starts = partyStartFloors(travellers.map((m) => m.checkpoint));
  const iLead = party.leader === ownName;
  const lead = async (start: number) => {
    setBusy(true);
    setError(null);
    const res = await social.partyRun(start);
    setBusy(false);
    if (!res.ok) setError(res.error);
  };
  return (
    <Panel title="Portal Gate" kicker="To Planet Terra, with your party" onClose={onClose}>
      {party.run ? (
        <p>Your party already has a run going. {party.run.members.includes(ownName) ? "Rejoin it from the party panel." : ""}</p>
      ) : iLead ? (
        <>
          <p>
            You lead. Everyone in your party who is in Aetheria comes through with you:{" "}
            <strong>{travellers.map((m) => m.name).join(", ")}</strong>.
            {staying.length > 0 &&
              ` Staying behind: ${staying.map((m) => `${m.name} (${m.location === "offline" ? "offline" : "in Terra"})`).join(", ")}.`}{" "}
            Each pays the {PORTAL_FEE_TERRA} Nexium crossing (waived if they can&apos;t).
          </p>
          <ul className="portal-rules">
            <li>Monsters are tougher and more numerous with more of you.</li>
            <li>
              Each of you keeps your own uncollected Nexium. Fall, and you lose yours, then watch the others until the floor is cleared.
            </li>
            <li>Boss loot goes to everyone standing; the killing blow wins a bonus roll.</li>
            <li>You lead the way down. Anyone can bank and return from a cleared floor.</li>
          </ul>
          <p className="muted small">The run can start on floor 1 or at a checkpoint every traveller has reached.</p>
          {!online && <p className="hub-msg hub-msg-err">Not connected to the game server.</p>}
          <div className="portal-starts">
            {[...starts].reverse().map((f, i) => (
              <button
                key={f}
                type="button"
                className={`btn ${i === 0 ? "btn-gold" : "btn-small"}`}
                disabled={!online || busy}
                onClick={() => void lead(f)}
              >
                {busy ? "Opening the gate…" : `Lead the party to floor ${f}${f > 1 ? ` (${tierOf(f)})` : ""}`}
              </button>
            ))}
          </div>
          {error && <p className="hub-msg hub-msg-err">{error}</p>}
        </>
      ) : (
        <>
          <p>
            <strong>{party.leader}</strong> leads your party: when they open the gate, everyone in Aetheria travels together.
          </p>
          <p className="muted small">Or go on your own (your party stays a party):</p>
          <div className="portal-others">
            {allowedStartFloors(progress.checkpointFloor)
              .slice()
              .reverse()
              .map((f) => (
                <button key={f} type="button" className="btn btn-small" disabled={!online} onClick={() => onEnter(f)}>
                  Alone to floor {f}
                </button>
              ))}
          </div>
        </>
      )}
    </Panel>
  );
}

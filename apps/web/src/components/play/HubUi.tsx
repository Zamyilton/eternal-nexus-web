"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  SHARED_FLOOR,
  CLASSES,
  MARTIAL_RANKS,
  APPRENTICE_DAYS,
  apprenticePrice,
  apprenticeActive,
  apprenticeRankName,
  apprenticeRankAllowed,
  apprenticeName,
  validApprenticeName,
  type ApprenticeDays,
  type MartialRankTier,
  DISINTEGRATION_UPGRADES,
  DUNGEON_FLOORS,
  ITEMS,
  NPC_LIST,
  NPCS,
  SKILLS,
  ARCADIA_RECOMMENDED_LEVEL,
  PORTAL_FEE_ARCADIA,
  PORTAL_FEE_TERRA,
  allowedStartFloors,
  partyStartFloors,
  tierOf,
  buildOf,
  getMartialRank,
  levelProgress,
  maxVitals,
  skillsTaughtBy,
  ELEMENT_IDS,
  ELEMENTS,
  MASTERY_TIERS,
  canChooseAffinity,
  learnBlock,
  magicOf,
  masteryProgress,
  trainerBoard,
  type ElementId,
  type SkillDefinition,
  type ClassId,
  type HubResponse,
  type NpcDefinition,
  type NpcId,
  type TravelPlace,
  type PartyView,
  type ProgressDoc,
  RED_ROOM,
  denizensFor,
  gearSoldBy,
  referralsLeft,
} from "@eternal-nexus/shared";
import { SkyClock } from "../sky/SkyClock";
import { PanelTabsStrip } from "./panelTabs";
import { ForgePanel, GearShop, Inventory, ReallocTab, SellList, StackShop } from "./Growth";
import type { SocialClient } from "@/lib/social";
import { NexiumHistoryList, SendNexium } from "./Nexium";
import { NpcTalk } from "./NpcTalk";
import { AffinityPicker, SkillBarEditor } from "./Magic";
import { useSocial } from "./Social";
import type { HubConnection, HubStatus } from "@/lib/hub";
import { GetNexium } from "./GetNexium";
import { setSharedFloorsWanted, sharedFloorsWanted } from "@/lib/sharedFloors";
import { RankTab, rankTitle } from "./Ranks";
import { MiniBar, StatsPlate } from "../hud/GameHud";
import { Leaderboards, socialSource } from "./Leaderboards";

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
  children,
  hold = false,
}: {
  name: string;
  classId: ClassId;
  progress: ProgressDoc;
  status: HubStatus;
  othersOnline: number;
  /** Under the name: the zone's badge. */
  children?: ReactNode;
  /** Keep the plate folded (a panel is open on a small screen). */
  hold?: boolean;
}) {
  const vitals = maxVitals(buildOf(progress).stats);
  const rank = getMartialRank(progress.martialRank);
  const xp = levelProgress(progress.xp);
  const conn = status.kind === "online" ? null : <ConnectionLine status={status} othersOnline={othersOnline} />;
  return (
    <StatsPlate
      hold={hold}
      compact={
        <>
          <div className="plate-head">
            <span className="plate-name">{name}</span>
            <span className="plate-level">Lv {progress.level}</span>
            <span className="plate-money" title="Nexium">
              ◈ {progress.nexium.toLocaleString()}
            </span>
          </div>
          {/* Aetheria's capital is a Safe Zone, so HP and mana stay full here. */}
          <div className="plate-bars">
            <MiniBar value={vitals.hp} max={vitals.hp} kind="hp" />
            <MiniBar value={vitals.mana} max={vitals.mana} kind="mana" />
          </div>
          {conn}
        </>
      }
    >
      <div className="hud-line">
        Human · {CLASSES[classId].name} · Level {progress.level}
      </div>
      <div className="hud-line hud-rank" title={rank?.name}>
        {rankTitle(classId, progress)}
      </div>
      {children}
      <Bar label="HP" value={vitals.hp} max={vitals.hp} kind="hp" />
      <Bar label="Mana" value={vitals.mana} max={vitals.mana} kind="mana" />
      <div className="hud-xp" role="meter" aria-label="Experience" aria-valuemin={0} aria-valuemax={xp.needed} aria-valuenow={xp.into}>
        <span className="hud-xp-fill" style={{ width: `${Math.round(xp.fraction * 100)}%` }} />
      </div>
      <div className="hud-nexium-row">
        <div className="hud-nexium" title="Nexium">
          <span aria-hidden="true">◈</span> {progress.nexium.toLocaleString()} Nexium
        </div>
        <GetNexium />
      </div>
      <SkyClock zone="aetheria" />
      {!conn && <ConnectionLine status={status} othersOnline={othersOnline} />}
    </StatsPlate>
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
      <PanelTabsStrip />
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

/* ---------- Denizen panel (trainer or market) ---------- */

type NpcTab = "talk" | "train" | "refer" | "apprentices" | "rank" | "board" | "weapons" | "wares" | "gear" | "sell" | "upgrade" | "realloc";

/** The class trainers run rank trials (trials.ts CLASS_TRAINER). */
const RANK_TRAINERS: readonly NpcId[] = ["kaelan", "thalorin", "rorik"];

const TABS: Record<NpcDefinition["role"], Array<[NpcTab, string]>> = {
  trainer: [
    ["talk", "Talk"],
    ["train", "Train"],
    ["refer", "Refer"],
    ["apprentices", "Apprentices"],
    ["rank", "Rank"],
    ["board", "Board"],
    ["weapons", "Weapons"],
  ],
  shop: [
    ["talk", "Talk"],
    ["wares", "Wares"],
    ["gear", "Armour"],
    ["sell", "Sell"],
  ],
  smith: [
    ["talk", "Talk"],
    ["upgrade", "Upgrade"],
  ],
  reallocation: [
    ["talk", "Talk"],
    ["realloc", "Reallocate"],
  ],
};

export function NpcPanel({
  npcId,
  classId,
  progress,
  hub,
  online,
  onClose,
  onTicket,
  onChoosePath,
  startTab,
}: {
  npcId: NpcId;
  classId: ClassId;
  progress: ProgressDoc;
  hub: HubConnection | null;
  online: boolean;
  onClose: () => void;
  /** Registered for a rank trial: into the ring with this ticket. */
  onTicket?: (ticket: string) => void;
  /** Open the path chooser. */
  onChoosePath?: (kind: "subclass" | "branch") => void;
  /** Open on this tab (the ceremony sends a Legend straight to Rank). */
  startTab?: NpcTab;
}) {
  const npc = NPCS[npcId];
  const { busy, message, run } = useAction();
  const offline = !hub || !online;
  const [tab, setTab] = useState<NpcTab>(startTab ?? "talk");
  const [apRank, setApRank] = useState<MartialRankTier>(1);
  const [apDays, setApDays] = useState<ApprenticeDays>(1);
  const [apName, setApName] = useState("");
  useEffect(() => setTab(startTab ?? "talk"), [npcId, startTab]);
  const tabs = TABS[npc.role].filter(
    ([t]) =>
      (t === "rank" || t === "board" || t === "apprentices" ? RANK_TRAINERS.includes(npcId)
        : t === "refer" ? npcId === "tyrian"
          : t === "weapons" ? gearSoldBy(npcId).length > 0
            : true),
  );
  // Their class's leaderboard (the board standing beside them in 3D).
  const classBoard = trainerBoard(npcId);
  const boardSource = useMemo(() => socialSource(hub?.social ?? null), [hub]);

  return (
    <Panel title={npc.name} kicker={npc.title} onClose={onClose}>
      <div className="npc-tabs" role="tablist" aria-label={`${npc.name}`}>
        {tabs.map(([t, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`chat-tab${tab === t ? " is-on" : ""}`}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "talk" ? (
        <NpcTalk npcId={npcId} hub={hub} online={online} />
      ) : tab === "board" && classBoard ? (
        <Leaderboards source={boardSource} initial={classBoard} boards={[classBoard]} />
      ) : (
        <>
          <p className="muted small">{npc.intro}</p>
          {offline && <p className="hub-msg hub-msg-err">Not connected to the Aetheria server, so trade is closed.</p>}
          {tab === "apprentices" && RANK_TRAINERS.includes(npcId) && (
            <section className="hub-note" aria-label="Hire a Denizen apprentice">
              <h3>Hire an apprentice</h3>
              <p>A Denizen bodyguard follows you into the wilds and protects your house.
                One at a time, and the contract counts real days even while you're offline.
                There is no refund if your apprentice dies.</p>
              {apprenticeActive(progress.apprentice) ? (
                <>
                  <p><strong>{apprenticeName(progress.apprentice!, "your Legend")}</strong> · {apprenticeRankName(progress.apprentice!.rank)} ·
                    {Math.max(1, Math.ceil((progress.apprentice!.expiresAt - Date.now()) / 86_400_000))} real day(s) remaining.
                    {typeof progress.apprentice?.xp === "number" ? ` · ${progress.apprentice.xp.toLocaleString()} XP` : ""}</p>
                  <label className="picker-label">Rename your apprentice
                    <input value={apName} maxLength={22} onChange={e => setApName(e.target.value)}
                      placeholder="A new name" />
                  </label>
                  <button type="button" className="btn btn-small" disabled={offline || busy !== null || !validApprenticeName(apName)}
                    onClick={() => run("apprentice-name", () => hub!.renameApprentice(apName.trim()), "Your apprentice has a new name.")}>
                    Save name
                  </button>
                </>
              ) : progress.martialRank <= 1 ? (
                <p>Novice Channelers cannot command apprentices. Advance to Primordial Adept to recruit a lower-ranked Denizen.</p>
              ) : (
                <>
                  <label className="picker-label">Apprentice rank
                    <select className="gear-select" value={apRank} onChange={(e) => setApRank(Number(e.target.value) as MartialRankTier)}>
                      {MARTIAL_RANKS.filter((r) => apprenticeRankAllowed(progress.martialRank, r.tier)).map((r) => <option key={r.id} value={r.tier}>{r.name}</option>)}
                    </select>
                  </label>
                  <label className="picker-label">Give your apprentice a name (optional)
                    <input value={apName} maxLength={22} onChange={e => setApName(e.target.value)} placeholder="Apprentice's name" />
                  </label>
                  <label className="picker-label">Duration (real time)
                    <select className="gear-select" value={apDays} onChange={(e) => setApDays(Number(e.target.value) as ApprenticeDays)}>
                      {APPRENTICE_DAYS.map((d) => <option key={d} value={d}>{d} {d === 1 ? "day" : "days"}</option>)}
                    </select>
                  </label>
                  <p>Charisma-adjusted price: <strong>◈ {apprenticePrice(apRank, apDays, buildOf(progress).stats).toLocaleString()}</strong>.
                    Rank improves survivability and damage against monsters; damage against other Legends is sharply reduced.</p>
                  <button type="button" className="btn btn-gold btn-small"
                    disabled={offline || busy !== null || !apprenticeRankAllowed(progress.martialRank, apRank) || (apName.length > 0 && !validApprenticeName(apName)) || progress.nexium < apprenticePrice(apRank, apDays, buildOf(progress).stats)}
                    onClick={() => run("apprentice", () => hub!.hireApprentice(npcId as "kaelan" | "thalorin" | "rorik", apRank, apDays, apName.trim() || undefined), "Your apprentice has been hired.")}>
                    Hire apprentice
                  </button>
                </>
              )}
              {progress.apprentice?.diedAt && <p className="muted small">Your previous apprentice fell in battle. Their contract ended without a refund.</p>}
              <Message message={message} />
            </section>
          )}
          {tab === "train" && (
            <>
              <TrainerList
                npcId={npcId}
                classId={classId}
                progress={progress}
                busy={busy}
                disabled={offline}
                onLearn={(id) => run(id, () => hub!.learn(id), `You learned ${SKILLS[id]!.name}.`)}
                onChoose={(e) => run("affinity", () => hub!.chooseAffinity(e), `${ELEMENTS[e].name} is bound to your mana circuit.`)}
              />
              {npcId === "thalorin" && classId === "mage" && progress.skills.includes("disintegration") && (
                <section className="hub-note">
                  <h3>Disintegration refinement · Tier {progress.disintegrationTier ?? 1}/4</h3>
                  {(() => {
                    const next = DISINTEGRATION_UPGRADES.find((upgrade) => upgrade.tier === (progress.disintegrationTier ?? 1) + 1);
                    return next ? (
                      <>
                        <p>Refine the spell circle, increasing its force and radius. Requires level {next.level}, {apprenticeRankName(next.rank)} and ◈ {next.nexium.toLocaleString()}.</p>
                        <button className="btn btn-small btn-gold" type="button"
                          disabled={offline || busy !== null || progress.level < next.level || progress.martialRank < next.rank || progress.nexium < next.nexium}
                          onClick={() => run("disintegration-refine", () => hub!.upgradeDisintegration(), "Disintegration refined.")}>
                          Refine Disintegration
                        </button>
                      </>
                    ) : <p>Maximum spell refinement reached.</p>;
                  })()}
                </section>
              )}
              <Message message={message} />
            </>
          )}
          {tab === "refer" && npcId === "tyrian" && <ReferTab progress={progress} hub={hub} online={!offline} />}
          {tab === "rank" && (
            <RankTab
              npcId={npcId}
              classId={classId}
              progress={progress}
              hub={hub}
              online={!offline}
              onTicket={(t) => onTicket?.(t)}
              onChoosePath={(k) => onChoosePath?.(k)}
            />
          )}
          {(tab === "weapons" || tab === "gear") && (
            <GearShop npcId={npcId} classId={classId} progress={progress} disabled={offline} buy={(id, r) => hub!.buyGear(id, r)} />
          )}
          {tab === "wares" && <StackShop npcId={npcId} progress={progress} disabled={offline} buy={(id, n) => hub!.buy(id, n)} />}
          {tab === "sell" && <SellList progress={progress} disabled={offline} sell={(g, i) => hub!.sell(g, i)} />}
          {tab === "upgrade" && <ForgePanel progress={progress} disabled={offline} upgrade={(id) => hub!.upgrade(id)} />}
          {tab === "realloc" && <ReallocTab progress={progress} disabled={offline} reallocate={() => hub!.reallocate()} />}
          <p className="hub-balance">
            <span aria-hidden="true">◈</span> {progress.nexium.toLocaleString()} Nexium
          </p>
        </>
      )}
    </Panel>
  );
}

/** Tyrian's side: vouch for a few Legends by name (redRoom.ts referrals). */
function ReferTab({ progress, hub, online }: { progress: ProgressDoc; hub: HubConnection | null; online: boolean }) {
  const { busy, message, run } = useAction();
  const [name, setName] = useState("");
  const left = referralsLeft(progress);
  return (
    <section className="hub-note" aria-label="Vouch for a Legend">
      <h3>Vouch for someone</h3>
      <p>
        Give a Legend&apos;s name and they&apos;ll find a note in their pack showing them the way. You may vouch for {RED_ROOM.referrals}, ever.
        Choose people who can keep quiet.
      </p>
      <p className="muted small">{left > 0 ? `${left} left.` : "You've vouched for all you may."}</p>
      <label className="picker-label">
        Their name
        <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="A Legend's name" />
      </label>
      <button
        type="button"
        className="btn btn-small"
        disabled={!hub || !online || busy !== null || left <= 0 || !name.trim()}
        onClick={() => run("refer", () => hub!.referToRedRoom(name.trim()), `${name.trim()} will find the note.`)}
      >
        {busy === "refer" ? "Writing…" : "Vouch"}
      </button>
      <Message message={message} />
    </section>
  );
}

function TrainerList({
  npcId,
  classId,
  progress,
  busy,
  disabled,
  onLearn,
  onChoose,
}: {
  npcId: NpcId;
  classId: ClassId;
  progress: ProgressDoc;
  busy: string | null;
  disabled: boolean;
  onLearn: (skillId: string) => void;
  onChoose: (element: ElementId) => void;
}) {
  const skills = skillsTaughtBy(npcId);
  const forClass = skills[0]?.classId;
  const matches = forClass === classId || forClass === "any";
  const magic = magicOf(progress);
  const row = (s: SkillDefinition) => {
    const known = progress.skills.includes(s.id);
    const why = known ? null : learnBlock(s, classId, progress);
    const afford = progress.nexium >= s.price;
    const label = known
      ? "Learned"
      : busy === s.id
        ? "Training…"
        : !matches
          ? "Class-locked"
          : why
            ? s.tier && s.element && magic.affinities.includes(s.element)
              ? MASTERY_TIERS[s.tier]!.name
              : s.level && progress.level < s.level
                ? `Level ${s.level}`
                : "Locked"
            : afford
              ? "Learn"
              : "Too costly";
    return (
      <li key={s.id} className={`hub-row${s.element ? ` element-${s.element}` : ""}`}>
        <div className="hub-row-main">
          <div className="hub-row-name">{s.name}</div>
          <div className="hub-row-desc">{s.description}</div>
          <div className="hub-row-meta">
            {s.manaCost} mana · {s.classId === "any" ? "Any class" : `${CLASSES[s.classId].name} skill`}
          </div>
          {why && matches && <div className="hub-row-why">{why}</div>}
        </div>
        <div className="hub-row-buy">
          <span className="hub-price">◈ {s.price}</span>
          <button
            type="button"
            className="btn btn-small btn-gold"
            disabled={disabled || known || !matches || Boolean(why) || !afford || busy !== null}
            onClick={() => onLearn(s.id)}
          >
            {label}
          </button>
        </div>
      </li>
    );
  };

  // Thalorin: the Mage's affinity, then arcane spells, then each element (held ones first).
  if (npcId === "thalorin" && classId === "mage") {
    const general = skills.filter((s) => !s.element && !s.rank && !s.subclass && !s.branch);
    const mine = skills.filter((s) => (s.subclass && s.subclass === progress.subclass) || (s.branch && s.branch === progress.branch));
    const techniques = skills.filter((s) => s.rank && !s.subclass && !s.branch);
    const order = [...magic.affinities, ...ELEMENT_IDS.filter((e) => !magic.affinities.includes(e))];
    return (
      <>
        {canChooseAffinity(classId, magic) && (
          <div className="hub-affinity">
            <h3 className="hub-sub">{magic.affinities.length ? "A new affinity" : "Your elemental affinity"}</h3>
            <AffinityPicker magic={magic} busy={busy === "affinity"} disabled={disabled} onPick={onChoose} />
          </div>
        )}
        <ul className="hub-list">{general.map(row)}</ul>
        {mine.length > 0 && (
          <>
            <h3 className="hub-sub">Your path</h3>
            <ul className="hub-list">{mine.map(row)}</ul>
          </>
        )}
        <h3 className="hub-sub">Rank techniques</h3>
        <ul className="hub-list">{techniques.map(row)}</ul>
        {order.map((e) => {
          const held = magic.affinities.includes(e);
          const m = masteryProgress(magic.mastery[e] ?? 0);
          return (
            <section key={e} className={`hub-element element-${e}${held ? "" : " is-locked"}`} style={{ ["--el" as string]: ELEMENTS[e].color }}>
              <h3 className="hub-sub">
                {ELEMENTS[e].name}
                <span className="muted small"> · {held ? `${m.name} mastery` : "not your affinity"}</span>
              </h3>
              <ul className="hub-list">{skills.filter((s) => s.element === e).map(row)}</ul>
            </section>
          );
        })}
      </>
    );
  }

  // Rank techniques and the Legend's own path; other paths' skills show in the path chooser instead.
  const basics = skills.filter((s) => !s.rank && !s.subclass && !s.branch);
  const path = skills.filter((s) => (s.subclass && s.subclass === progress.subclass) || (s.branch && s.branch === progress.branch));
  const techniques = skills.filter((s) => s.rank && !s.subclass && !s.branch);
  return (
    <>
      {!matches && forClass && (
        <p className="hub-note">
          Skills are class-locked: {NPCS[npcId].name.split(" ").pop()} teaches {PLURAL[forClass]}. {PLURAL[classId]} train with{" "}
          {trainerFor(classId)}.
        </p>
      )}
      {forClass === "any" && (
        <p className="hub-note">
          The Church teaches every Legend. {classId === "mage" ? "Your deep mana makes you the strongest healer." : "Healing costs you more mana and recovers slower than it does a Mage."}
        </p>
      )}
      <ul className="hub-list">{(matches && forClass !== "any" ? basics : skills).map(row)}</ul>
      {matches && forClass !== "any" && (
        <>
          {path.length > 0 && (
            <>
              <h3 className="hub-sub">Your path</h3>
              <ul className="hub-list">{path.map(row)}</ul>
            </>
          )}
          {!progress.subclass && <p className="hub-note">Each path (subclass and branch) brings skills of its own: choose one from the Rank tab when your rank allows.</p>}
          <h3 className="hub-sub">Rank techniques</h3>
          <ul className="hub-list">{techniques.map(row)}</ul>
        </>
      )}
    </>
  );
}

const PLURAL: Record<ClassId, string> = { swordsman: "Swordsmen", mage: "Mages", merchant: "Merchants" };

function trainerFor(classId: ClassId): string {
  const npc = NPC_LIST.find((n) => n.role === "trainer" && skillsTaughtBy(n.id).some((s) => s.classId === classId));
  return npc ? `${npc.name} (${npc.title})` : "another trainer";
}

/* ---------- Bag ---------- */

export function BagPanel({
  classId,
  progress,
  hub,
  online,
  onClose,
  sendTo,
}: {
  classId: ClassId;
  progress: ProgressDoc;
  hub: HubConnection | null;
  online: boolean;
  onClose: () => void;
  /** Opened from a Legend's card: send Nexium to them. */
  sendTo?: string;
}) {
  const { message } = useAction();
  const [sent, setSent] = useState(0);
  useEffect(() => {
    if (sendTo) document.getElementById("bag-nexium")?.scrollIntoView({ block: "start" });
  }, [sendTo]);
  const offline = !hub || !online;
  return (
    <Panel title="Bag" kicker="Your Legend" onClose={onClose}>
      <Inventory classId={classId} progress={progress} disabled={offline} equip={(r) => hub!.equip(r)} growBag={() => hub!.growBag()} social={hub?.social ?? null} />

      <h3 className="hub-sub" id="bag-skills">Skill bar</h3>
      {progress.skills.length === 0 && (
        <p className="muted small">No trained skills yet. Visit your class&apos;s training ground, or High Priestess Lyanna at the Church.</p>
      )}
      <SkillBarEditor classId={classId} progress={progress} save={offline ? null : (bar) => hub!.saveSkillBar(bar)} />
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
  onPlace,
  onHearthward,
  onBoards,
  progress,
}: {
  hub: HubConnection | null;
  online: boolean;
  onClose: () => void;
  onArrive: (npcId: NpcId) => void;
  /** Whose places these are (the Red Room is listed only for those let in). */
  progress?: Pick<ProgressDoc, "redRoom">;
  /** The Hall of Depths board beside the Portal Gate (how the 2D view reads the leaderboards in the world). */
  onBoards?: () => void;
  /** The Hearthward's plots (player housing). */
  onHearthward?: () => void;
  /** Opens the Portal Gate (also how the 2D view reaches Terra). */
  onPortal?: () => void;
  /** Arrived at the Forest Gate or the Enforcers' Bureau (also how the 2D view reaches the wilds). */
  onPlace?: (place: TravelPlace) => void;
}) {
  const [placeBusy, setPlaceBusy] = useState<TravelPlace | null>(null);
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
        {onBoards && (
          <li className="hub-row">
            <div className="hub-row-main">
              <div className="hub-row-name">The Hall of Depths</div>
              <div className="hub-row-meta">The leaderboards, beside the Portal Gate</div>
            </div>
            <button type="button" className="btn btn-small" onClick={onBoards}>
              Read
            </button>
          </li>
        )}
        {onHearthward && (
          <li className="hub-row">
            <div className="hub-row-main">
              <div className="hub-row-name">The Hearthward</div>
              <div className="hub-row-meta">Thirty plots for Legends&apos; houses · east of the plaza</div>
            </div>
            <button type="button" className="btn btn-small" onClick={onHearthward}>
              Plots
            </button>
          </li>
        )}
        {onPlace &&
          (
            [
              ["forest-gate", "Forest Gate", "Out to the Old Forest · a PvP Zone"],
              ["enforcers-bureau", "Enforcers' Bureau", "The bounty board · the Redemption Fee"],
              ["guild-hall", "Guild Hall", "Found a guild · the registry"],
            ] as const
          ).map(([place, name, meta]) => (
            <li key={place} className="hub-row">
              <div className="hub-row-main">
                <div className="hub-row-name">{name}</div>
                <div className="hub-row-meta">{meta}</div>
              </div>
              <button
                type="button"
                className="btn btn-small"
                disabled={!hub || !online || placeBusy !== null || busy !== null}
                onClick={async () => {
                  setPlaceBusy(place);
                  setError(null);
                  const res = await hub!.travel({ place });
                  setPlaceBusy(null);
                  if (res.ok) onPlace(place);
                  else setError(res.error);
                }}
              >
                {placeBusy === place ? "Going…" : "Go"}
              </button>
            </li>
          ))}
        {denizensFor(NPC_LIST, Boolean(progress?.redRoom)).map((npc) => (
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

/** Where a Terra run goes: a shared floor (other Legends may be there) or a private one. */
type EnterTerra = (start: number, shared: boolean) => Promise<string | null> | void;

/** The gate's choice: share Terra's floors with other Legends (remembered on this device). */
function useSharedChoice() {
  const [shared, setShared] = useState(true);
  useEffect(() => setShared(sharedFloorsWanted()), []);
  const toggle = (
    <label className="portal-shared">
      <input
        type="checkbox"
        checked={shared}
        onChange={(e) => {
          setShared(e.target.checked);
          setSharedFloorsWanted(e.target.checked);
        }}
      />
      <span>
        <strong>Share the floor with other Legends</strong>
        <span className="muted small">
          {shared
            ? ` Up to ${SHARED_FLOOR.cap} Legends on one floor. A monster's loot goes to whoever lands the killing blow (and their party); boss loot goes to everyone there.`
            : " A private run: only you (and your party) on each floor."}
        </span>
      </span>
    </label>
  );
  return { shared, toggle };
}

/** The capital's Portal Gate (canon: gates connect the galaxy's capitals): Terra, or another world. */
export function PortalPanel(props: Parameters<typeof TerraPortal>[0]) {
  const [dest, setDest] = useState<"terra" | "worlds">("terra");
  const tabs = props.onPlanet ? (
    <div className="portal-tabs" role="tablist" aria-label="Destination">
      <button type="button" role="tab" aria-selected={dest === "terra"} className={`btn btn-small${dest === "terra" ? " btn-gold" : ""}`} onClick={() => setDest("terra")}>
        Planet Terra
      </button>
      <button type="button" role="tab" aria-selected={dest === "worlds"} className={`btn btn-small${dest === "worlds" ? " btn-gold" : ""}`} onClick={() => setDest("worlds")}>
        Other worlds · Arcadia
      </button>
    </div>
  ) : null;
  if (dest === "worlds" && props.onPlanet)
    return (
      <Panel title="Portal Gate" kicker="To the other worlds" onClose={props.onClose}>
        {tabs}
        <OtherWorlds progress={props.progress} online={props.online} onPlanet={props.onPlanet} />
      </Panel>
    );
  return <TerraPortal {...props} tabs={tabs} />;
}

function TerraPortal({
  progress,
  online,
  onClose,
  onEnter,
  social,
  ownName,
  onPlanet: _onPlanet,
  tabs,
}: {
  /** The destination tabs, shown at the top. */
  tabs?: ReactNode;
  progress: ProgressDoc;
  online: boolean;
  onClose: () => void;
  onEnter: EnterTerra;
  /** Party runs: the leader takes everyone in Aetheria through together. */
  social?: SocialClient | null;
  ownName?: string;
  /** Another planet: Arcadia (paid at the gate). */
  onPlanet?: (planet: "arcadia") => Promise<string | null>;
}) {
  useSocial(social ?? null);
  const { shared, toggle } = useSharedChoice();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const party = social?.state.party ?? null;
  if (party && party.members.length > 1 && social) {
    return (
      <PartyPortal
        tabs={tabs}
        party={party}
        social={social}
        ownName={ownName ?? ""}
        progress={progress}
        online={online}
        onClose={onClose}
        onEnter={onEnter}
        shared={shared}
        toggle={toggle}
      />
    );
  }
  const enter = async (f: number) => {
    setBusy(true);
    setError(null);
    const err = await onEnter(f, shared);
    setBusy(false);
    if (err) setError(err);
  };
  const starts = allowedStartFloors(progress.checkpointFloor);
  const deepest = starts.at(-1)!;
  const others = starts.filter((f) => f !== 1 && f !== deepest);
  const fee = PORTAL_FEE_TERRA;
  const healing = Object.entries(progress.inventory).reduce((n, [id, c]) => n + (ITEMS[id]?.restores.hp ? c : 0), 0);
  const mana = Object.entries(progress.inventory).reduce((n, [id, c]) => n + (ITEMS[id]?.restores.mana ? c : 0), 0);
  const potions = healing + mana;
  return (
    <Panel title="Portal Gate" kicker="To Planet Terra" onClose={onClose}>
      {tabs}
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
        {potions > 0 ? `You carry ${healing} health and ${mana} mana potions.` : "You carry no potions. The Market sells them."}
      </p>
      {toggle}
      {!online && <p className="hub-msg hub-msg-err">Not connected to the game server.</p>}
      <div className="portal-starts">
        {[deepest, ...(deepest === 1 ? [] : [1])].map((f) => (
          <button key={f} type="button" className={`btn ${f === deepest ? "btn-gold" : ""}`} disabled={!online || busy} onClick={() => void enter(f)}>
            {busy ? "Opening the gate…" : f === 1 ? "Enter at floor 1" : `Resume at floor ${f} (checkpoint · ${tierOf(f)})`}
          </button>
        ))}
      </div>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
      {others.length > 0 && (
        <div className="portal-others">
          <span className="muted small">Or start at an earlier checkpoint:</span>
          {others.map((f) => (
            <button key={f} type="button" className="btn btn-small" disabled={!online || busy} onClick={() => void enter(f)}>
              Floor {f}
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}

/** Canon "Galactic Map": the core planets the Portal Gate knows. Arcadia is open; the rest keep their canon rules for now. */
const SEALED_WORLDS: ReadonlyArray<[string, string]> = [
  ["Planet Tempest", "Choking mana, raging seas and volcanoes; wyverns and dragons. Not yet open."],
  ["Planet Elysium", "No conflict within its borders; every power is weakened. Not yet open."],
  ["Planet Celestia", "Closed to low-level humans, demons and Legends of bad reputation."],
  ["Planet Infernus", "The demon realm: a Legend who becomes a Demon is taken there."],
  ["Planet Nexus", "Mana ten times denser than the demon realm. Lethal below the Gog."],
  ["Planet Abyss", "Its story will be written by Legends themselves."],
];

function OtherWorlds({ progress, online, onPlanet }: { progress: ProgressDoc; online: boolean; onPlanet: (planet: "arcadia") => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const low = progress.level < ARCADIA_RECOMMENDED_LEVEL;
  return (
    <div className="portal-worlds">
      <h3>Other worlds</h3>
      <div className="hub-row">
        <div className="hub-row-main">
          <div className="hub-row-name">Planet Arcadia · the fairy kingdom</div>
          <div className="hub-row-meta">
            Mana everywhere, evenly spread, so humans survive. Monsters level {ARCADIA_RECOMMENDED_LEVEL}–42; keep away from the World Tree unless you are strong
            enough. A Contested Zone. Crossing: ◈ {PORTAL_FEE_ARCADIA}.
          </div>
          {low && <div className="hub-row-meta hub-msg-err">Recommended from level {ARCADIA_RECOMMENDED_LEVEL}. You are level {progress.level}.</div>}
          {progress.nexium < PORTAL_FEE_ARCADIA && (
            <div className="hub-row-meta hub-msg-err">
              The crossing costs ◈ {PORTAL_FEE_ARCADIA}; you have ◈ {progress.nexium.toLocaleString()}. Earn more in Terra first.
            </div>
          )}
        </div>
        <button
          type="button"
          className="btn btn-small btn-gold"
          disabled={!online || busy || progress.nexium < PORTAL_FEE_ARCADIA}
          onClick={async () => {
            setBusy(true);
            setError(await onPlanet("arcadia"));
            setBusy(false);
          }}
        >
          {busy ? "Opening…" : "Travel"}
        </button>
      </div>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
      <ul className="portal-sealed">
        {SEALED_WORLDS.map(([name, rule]) => (
          <li key={name}>
            <b>{name}</b> <span className="muted small">{rule}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Portal Gate for a Legend in a party: the leader leads everyone in Aetheria through; others can still go alone. */
function PartyPortal({
  tabs,
  party,
  social,
  ownName,
  progress,
  online,
  onClose,
  onEnter,
  shared,
  toggle,
}: {
  tabs?: ReactNode;
  party: PartyView;
  social: SocialClient;
  ownName: string;
  progress: ProgressDoc;
  online: boolean;
  onClose: () => void;
  onEnter: EnterTerra;
  /** Share the floor with other Legends, and the switch for it. */
  shared: boolean;
  toggle: ReactNode;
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
    const res = await social.partyRun(start, shared);
    setBusy(false);
    if (!res.ok) setError(res.error);
  };
  return (
    <Panel title="Portal Gate" kicker="To Planet Terra, with your party" onClose={onClose}>
      {tabs}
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
            {shared && <li>On a shared floor other Legends may be fighting too: a monster&apos;s loot goes to the party that lands the killing blow.</li>}
          </ul>
          {toggle}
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
          {toggle}
          <div className="portal-others">
            {allowedStartFloors(progress.checkpointFloor)
              .slice()
              .reverse()
              .map((f) => (
                <button
                  key={f}
                  type="button"
                  className="btn btn-small"
                  disabled={!online || busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    const err = await onEnter(f, shared);
                    setBusy(false);
                    if (err) setError(err);
                  }}
                >
                  Alone to floor {f}
                </button>
              ))}
          </div>
        </>
      )}
    </Panel>
  );
}

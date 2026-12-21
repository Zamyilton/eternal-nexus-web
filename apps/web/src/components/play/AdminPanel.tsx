"use client";

import { useState, type FormEvent } from "react";
import {
  ADMIN_GRANT_MAX,
  ADMIN_KIT_MAX_LEVEL,
  ADMIN_MESSAGES,
  BUILT_FLOORS,
  CLASS_LIST,
  CLASSES,
  MARTIAL_RANKS,
  expectedFloorForLevel,
  type AdminClassChangeRequest,
  type AdminGrimoireRequest,
  type AdminRankRequest,
  type AdminKitRequest,
  type ClassId,
  type AdminFloorRequest,
  type AdminGrantRequest,
  type AdminResponse,
  type AdminTransfersResponse,
  SKY_PHASES,
  WEATHERS,
  WEATHER_LOOK,
  type AdminSkyRequest,
  type AdminDragonRequest,
} from "@eternal-nexus/shared";
import { newRequestId } from "@/lib/hub";
import type { SocialClient } from "@/lib/social";
import { Panel } from "./HubUi";
import { InsightsSection } from "./InsightsSection";

// Owner tools, shown only to accounts the game server says hold the `admin`
// claim. The server checks the claim again on every request and logs each use;
// this panel is just buttons. Loaded on demand, so players never download it.

export default function AdminPanel({
  social,
  where,
  onEnterFloor,
  onClose,
}: {
  social: SocialClient | null;
  where: "aetheria" | "terra" | "forest" | "plains" | "arcadia";
  /** Aetheria: the server agreed; go to Terra on this floor. */
  onEnterFloor?: (floor: number) => void;
  onClose: () => void;
}) {
  const [floor, setFloor] = useState("10");
  const [amount, setAmount] = useState("1000");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState("");
  const [history, setHistory] = useState<Extract<AdminTransfersResponse, { ok: true }> | null>(null);
  const [classOf, setClassOf] = useState("");
  const [newClass, setNewClass] = useState<ClassId>("swordsman");
  const [confirmClass, setConfirmClass] = useState(false);
  const [newSub, setNewSub] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [rankOf, setRankOf] = useState("");
  const [rankTier, setRankTier] = useState("2");
  const [kitLevel, setKitLevel] = useState("31");
  const [grimoireTarget, setGrimoireTarget] = useState("");
  const [grimoireGearId, setGrimoireGearId] = useState("");
  const [grimoireAction, setGrimoireAction] = useState<AdminGrimoireRequest["action"]>("grant");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (type: string, body: unknown, after?: (res: AdminResponse) => void) => {
    if (!social) return;
    setBusy(true);
    setMessage(null);
    const res = await social.request<AdminResponse>(type, body);
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: res.note } : { ok: false, text: res.error });
    if (res.ok) after?.(res);
  };

  const jump = (e: FormEvent) => {
    e.preventDefault();
    void run(ADMIN_MESSAGES.floor, { floor: Number(floor) } satisfies AdminFloorRequest, (res) => {
      if (where === "aetheria" && res.ok && res.start) onEnterFloor?.(res.start);
    });
  };
  const grant = (e: FormEvent) => {
    e.preventDefault();
    void run(ADMIN_MESSAGES.grant, {
      amount: Number(amount),
      to: to.trim() || undefined,
      requestId: newRequestId(),
    } satisfies AdminGrantRequest);
  };

  const lookup = async (e?: FormEvent) => {
    e?.preventDefault();
    if (e) setMessage(null);
    if (!social || !who.trim()) return;
    setBusy(true);
    const res = await social.request<AdminTransfersResponse>(ADMIN_MESSAGES.transfers, { name: who.trim() });
    setBusy(false);
    if (res.ok) setHistory(res);
    else setMessage({ ok: false, text: res.error });
  };
  const changeClass = (e: FormEvent) => {
    e.preventDefault();
    if (!classOf.trim()) return;
    if (!confirmClass) {
      setConfirmClass(true);
      return;
    }
    setConfirmClass(false);
    void run(ADMIN_MESSAGES.classChange, {
      name: classOf.trim(),
      classId: newClass,
      ...(newSub ? { subclass: newSub } : {}),
      ...(newSub && newBranch ? { branch: newBranch } : {}),
      requestId: newRequestId(),
    } satisfies AdminClassChangeRequest);
  };
  const manageBook = (e: FormEvent) => {
    e.preventDefault();
    if (!grimoireTarget.trim()) return;
    void run(ADMIN_MESSAGES.grimoire, {
      name: grimoireTarget.trim(), action: grimoireAction,
      ...(grimoireGearId.trim() ? { gearId: grimoireGearId.trim() } : {}),
      requestId: newRequestId(),
    } satisfies AdminGrimoireRequest);
  };
  const setRank = (e: FormEvent) => {
    e.preventDefault();
    if (!rankOf.trim()) return;
    void run(ADMIN_MESSAGES.rank, { name: rankOf.trim(), tier: Number(rankTier), requestId: newRequestId() } satisfies AdminRankRequest);
  };
  const subOptions = CLASSES[newClass].subclasses;
  const branchOptions = subOptions.find((s) => s.id === newSub)?.branches ?? [];
  const kit = (e: FormEvent) => {
    e.preventDefault();
    void run(ADMIN_MESSAGES.kit, { level: Number(kitLevel), requestId: newRequestId() } satisfies AdminKitRequest);
  };
  const reverse = (id: string) =>
    void run(ADMIN_MESSAGES.reverse, { transferId: id }, () => {
      void lookup();
    });

  return (
    <Panel title="Owner tools" kicker="Admin" onClose={onClose}>
      <p className="muted small">
        Only your account sees this. The server checks your admin claim on every use and logs who, what and when.
      </p>
      <InsightsSection social={social} />
      {(where === "aetheria" || where === "terra") && (
      <form className="admin-row" onSubmit={jump}>
        <label>
          <span>{where === "aetheria" ? "Enter Terra on floor" : "Jump this run to floor"}</span>
          <input type="number" min={1} max={BUILT_FLOORS} value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Floor" />
        </label>
        <button type="submit" className="btn btn-small btn-gold" disabled={busy}>
          {where === "aetheria" ? "Go" : "Jump"}
        </button>
      </form>
      )}
      {where === "terra" && (
        <p className="muted small">Moves everyone in this run. Arriving on a checkpoint floor banks and saves it, as usual.</p>
      )}
      <form className="admin-row" onSubmit={grant}>
        <label>
          <span>Grant Nexium</span>
          <input
            type="number"
            min={1}
            max={ADMIN_GRANT_MAX}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-label="Amount"
          />
        </label>
        <label>
          <span>To (blank: yourself)</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Legend's name" aria-label="Legend to grant to" />
        </label>
        <button type="submit" className="btn btn-small btn-gold" disabled={busy}>
          Grant
        </button>
      </form>
      {where !== "aetheria" && (
        <div className="admin-row">
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run(ADMIN_MESSAGES.refill, {})}>
            Refill HP and mana
          </button>
        </div>
      )}
      {(where === "forest" || where === "plains") && (
        <div className="admin-row">
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run(ADMIN_MESSAGES.raid, {})}>
            Raid my house now
          </button>
        </div>
      )}
      {where === "aetheria" && <div className="admin-row">
        <button type="button" className="btn btn-small btn-danger" disabled={busy}
          onClick={() => void run(ADMIN_MESSAGES.capitalInvasion, {})}>
          Trigger capital invasion
        </button>
      </div>}
      <form className="admin-row" onSubmit={changeClass}>
        <label>
          <span>Change the class of</span>
          <input
            value={classOf}
            onChange={(e) => {
              setClassOf(e.target.value);
              setConfirmClass(false);
            }}
            placeholder="Legend's name"
            aria-label="Legend whose class to change"
          />
        </label>
        <label>
          <span>to</span>
          <select
            className="gear-select"
            value={newClass}
            onChange={(e) => {
              setNewClass(e.target.value as ClassId);
              setNewSub("");
              setNewBranch("");
              setConfirmClass(false);
            }}
          >
            {CLASS_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>path</span>
          <select
            className="gear-select"
            value={newSub}
            onChange={(e) => {
              setNewSub(e.target.value);
              setNewBranch("");
              setConfirmClass(false);
            }}
            aria-label="Subclass in the new class"
          >
            <option value="">No subclass</option>
            {subOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {newSub && (
          <label>
            <span>branch</span>
            <select
              className="gear-select"
              value={newBranch}
              onChange={(e) => {
                setNewBranch(e.target.value);
                setConfirmClass(false);
              }}
              aria-label="Branch in the new class"
            >
              <option value="">No branch</option>
              {branchOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" className={`btn btn-small ${confirmClass ? "btn-danger" : "btn-gold"}`} disabled={busy || !classOf.trim()}>
          {confirmClass ? "Confirm change" : "Change class"}
        </button>
      </form>
      {confirmClass && (
        <p className="hub-note">
          {classOf.trim()} becomes a {CLASS_LIST.find((c) => c.id === newClass)!.name}: skills from their old class are removed and
          refunded, class weapons become the new class&apos;s weapon of the same grade, rarity and upgrades, and every placed stat point is
          released to place again, free. Their Martial Arts rank stays (it was earned in trials); their old subclass and branch are
          cleared, and the new class&apos;s path you pick here is set if their rank allows it, otherwise they choose it themselves with
          their new trainer. A trial under way is cancelled without counting as a failure. Name, look, Nexium, level, checkpoints and
          friends stay. Not while they&apos;re in Terra.
        </p>
      )}
      <form className="admin-row" onSubmit={manageBook}>
        <label>
          <span>Grimoire: Legend's name</span>
          <input value={grimoireTarget} onChange={(e) => setGrimoireTarget(e.target.value)}
            maxLength={32} placeholder="Mage's name" aria-label="Mage receiving or changing a grimoire bind" />
        </label>
        <label>
          <span>Admin action</span>
          <select className="gear-select" value={grimoireAction}
            onChange={(e) => setGrimoireAction(e.target.value as AdminGrimoireRequest["action"])}>
            <option value="grant">Grant bound Legendary Grimoire</option>
            <option value="bind">Bind owned grimoire</option>
            <option value="unbind">Remove grimoire bind</option>
          </select>
        </label>
        {grimoireAction !== "grant" && <label>
          <span>Gear ID (optional if only one)</span>
          <input value={grimoireGearId} onChange={(e) => setGrimoireGearId(e.target.value)}
            placeholder="e.g. g42" maxLength={80} aria-label="Exact grimoire instance ID" />
        </label>}
        <button type="submit" className="btn btn-small btn-gold" disabled={busy || !grimoireTarget.trim()}>
          Apply grimoire change
        </button>
        <p className="muted small">All changes are logged and server-verified. An unbound Nexus Grimoire can be sold but cannot be bought again.</p>
      </form>
      <form className="admin-row" onSubmit={setRank}>
        <label>
          <span>Set Martial Arts rank of</span>
          <input type="text" maxLength={32} value={rankOf} onChange={(e) => setRankOf(e.target.value)} placeholder="Legend's name" aria-label="Legend whose rank to set" />
        </label>
        <label>
          <span>to</span>
          <select className="gear-select" value={rankTier} onChange={(e) => setRankTier(e.target.value)} aria-label="Rank">
            {MARTIAL_RANKS.map((r) => (
              <option key={r.tier} value={r.tier}>
                {r.tier} · {r.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-small btn-gold" disabled={busy || !rankOf.trim()}>
          Set rank
        </button>
      </form>
      <p className="muted small">
        No fee, trial or ceremony. Lowering a rank takes back what that rank opened: a subclass or branch the rank no longer allows is
        cleared (placed stat points stay, regrown at the class&apos;s own rates) and skills it can&apos;t hold are removed and refunded in
        full. Any trial cooldown is cleared, and a trial under way is called off without counting as a failure.
      </p>
      <div className="admin-row admin-sky">
        <span>Sky over {where === "terra" ? "Terra (the dungeon's atmosphere)" : "Aetheria (the capital and the wilds)"}</span>
        <div className="admin-sky-buttons" role="group" aria-label="Weather">
          {WEATHERS.map((w) => (
            <button
              key={w}
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => void run(ADMIN_MESSAGES.sky, { zone: where === "terra" ? "terra" : "aetheria", weather: w } satisfies AdminSkyRequest)}
            >
              {WEATHER_LOOK[w].name}
            </button>
          ))}
        </div>
        <div className="admin-sky-buttons" role="group" aria-label="Time of day">
          {[...SKY_PHASES, "noon" as const].map((p) => (
            <button
              key={p}
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => void run(ADMIN_MESSAGES.sky, { zone: where === "terra" ? "terra" : "aetheria", phase: p } satisfies AdminSkyRequest)}
            >
              {p === "noon" ? "Midday" : p[0]!.toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
        <span className="muted small">
          Weather changes over 20 seconds and holds for 20 minutes. A time of day moves the clock forward to its start, for everyone online.
        </span>
      </div>
      {where !== "terra" && (
        <div className="admin-row admin-sky">
          <span>The dragon (every zone at once)</span>
          <div className="admin-sky-buttons" role="group" aria-label="The dragon">
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => void run(ADMIN_MESSAGES.dragon, { kind: "flyover" } satisfies AdminDragonRequest)}
            >
              Flyover now
            </button>
            <button
              type="button"
              className="btn btn-small btn-danger"
              disabled={busy}
              onClick={() => void run(ADMIN_MESSAGES.dragon, { kind: "landing" } satisfies AdminDragonRequest)}
            >
              Land in the plains
            </button>
          </div>
          <span className="muted small">
            A flyover crosses the plains, the forest and the capital in about a minute. A landing crosses the other way and lands on the
            Scorched Rise as a world boss, announced in every zone.
          </span>
        </div>
      )}
      {where === "aetheria" && (
        <form className="admin-row" onSubmit={kit}>
          <label>
            <span>Test kit: become a typical level</span>
            <input
              type="number"
              min={1}
              max={ADMIN_KIT_MAX_LEVEL}
              value={kitLevel}
              onChange={(e) => setKitLevel(e.target.value)}
              aria-label="Level"
            />
          </label>
          <button type="submit" className="btn btn-small" disabled={busy}>
            Apply
          </button>
          <span className="muted small">
            Sets your level, places points like a typical Legend of your class and equips the gear expected around floor{" "}
            {expectedFloorForLevel(Number(kitLevel) || 1)}, for balance checks.
          </span>
        </form>
      )}
      <form className="admin-row" onSubmit={lookup}>
        <label>
          <span>Transfer history of</span>
          <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="Legend's name" aria-label="Legend's transfers" />
        </label>
        <button type="submit" className="btn btn-small" disabled={busy}>
          Show
        </button>
      </form>
      {history && (
        <div className="admin-transfers">
          <div className="muted small">
            {history.name}: {history.transfers.length} transfer{history.transfers.length === 1 ? "" : "s"}
          </div>
          <ul className="nexium-history">
            {history.transfers.map((t) => (
              <li key={t.id} className={t.reversed ? "is-reversed" : ""}>
                <span className="nexium-when">{new Date(t.at).toLocaleString("en-NG")}</span>
                <span className="nexium-what">
                  {t.direction === "sent" ? `To ${t.other}` : `From ${t.other}`} · paid {t.amount.toLocaleString()}, tax{" "}
                  {t.tax.toLocaleString()}, received {t.received.toLocaleString()}
                  <span className="nexium-ref">{t.id}</span>
                </span>
                <span className="nexium-amount">
                  {t.reversed ? (
                    <span className="nexium-status">Reversed</span>
                  ) : (
                    <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => reverse(t.id)}>
                      Reverse
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {message && <p className={`hub-msg ${message.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{message.text}</p>}
    </Panel>
  );
}

import Image from "next/image";
import Link from "next/link";
import { ALCHEMY_RANKS, MARTIAL_RANKS } from "@eternal-nexus/shared";
import { BuildALegend } from "@/components/site/BuildALegend";
import { FreeToPlay } from "@/components/site/InfoBits";
import { RaceSwitch } from "@/components/site/RaceSwitch";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteShell } from "@/components/site/SiteShell";
import { StarMap } from "@/components/site/StarMap";
import { pageMeta } from "@/lib/share";
import "./site.css";

// Ported from legacy/eternal-nexus-site.html. Section order and copy are kept;
// the Echoes section and Play buttons are new.

export const metadata = pageMeta("/");

const MARQUEE = ["Every Legend starts human", "Nine core planets", "Race-switching is permanent", "The Architect is still missing"];

export default function Home() {
  return (
    <SiteShell>
      <section className="hero">
        <div className="hero-inner" id="heroInner">
          <div className="hud h1">
            <div className="k">Martial rank</div>
            <div className="v">
              {MARTIAL_RANKS[0]!.name} —{" "}
              <span className="mono" data-count="1">
                0
              </span>{" "}
              of {MARTIAL_RANKS.length}
            </div>
            <div className="bar">
              <i data-fill="10" />
            </div>
          </div>
          <div className="hud h2">
            <div className="k">Core planets</div>
            <div className="v">
              <span className="mono" data-count="9">
                0
              </span>{" "}
              hold the galaxy together
            </div>
            <div className="bar">
              <i data-fill="100" />
            </div>
          </div>
          <div className="hud h3">
            <div className="k">Nexium balance</div>
            <div className="v">Starting purse — spend it well</div>
            <div className="bar">
              <i data-fill="22" />
            </div>
          </div>

          <div className="emblem-wrap" id="emblemWrap">
            <Image
              src="/images/emblem-640.png"
              alt="The Eternal Nexus emblem — a gold ring crossed by a blue spike of light"
              width={480}
              height={480}
              priority
              sizes="(max-width: 600px) 42vw, 240px"
            />
          </div>
          <h1>
            <span data-scramble>Eternal Nexus</span>
            <span className="sub">Legends Unbound</span>
          </h1>
          <p className="tag">
            Summoned from Earth into a galaxy that runs on mana. You start human on Planet Aetheria. Everything after that is yours to
            decide — including what species you become.
          </p>
          <div className="hero-cta">
            <Link href="/play" className="btn btn-gold btn-play">
              Play free in your browser
            </Link>
            <FreeToPlay />
            <div className="status">
              <i />
              Main game in development — first arriving on Roblox
            </div>
          </div>
        </div>
        <div className="scroll-cue" />
      </section>

      <div className="marquee" aria-hidden="true">
        <div className="track">
          {[...MARQUEE, ...MARQUEE].map((m, i) => (
            <span key={i}>{m}</span>
          ))}
        </div>
      </div>

      <section className="lede">
        <div className="wrap">
          <div className="kicker">THE SUMMONING</div>
          <h2>You are the main character of your own life. The Nexus agrees.</h2>
          <p>
            Legends are summoned from Earth at the moment they die or are cut off from civilization. What waits on the other side is a
            galaxy called the <strong>Nexus</strong> — billions of planets, nine of which hold the whole thing together. Without those nine,
            it collapses.
          </p>
          <p>
            You arrive on <strong>Planet Aetheria</strong>: neutral ground, rich in mana and minerals, the hub where every Legend learns how
            mana moves, how to get stronger, and where their limits actually are. It resembles Earth closely enough that adapting is
            possible. Nothing past it does.
          </p>
        </div>
      </section>

      <div className="rule" />

      {/* ============ ECHOES (web edition) ============ */}
      <section className="lede echoes" id="echoes">
        <div className="wrap">
          <div className="kicker">PLAY NOW — THE WEB EDITION</div>
          <h2>Eternal Nexus: Echoes</h2>
          <p>
            A stylized chapter of the Nexus you can play in your browser. <strong>Echoes</strong> is the prequel — the story set before the
            main game, where the Architect mystery begins — and, once the main game launches, a side story running alongside it.
          </p>
          <ol className="echo-steps">
            <li>
              <b>Arrive human</b>
              <span>Shape your Legend and step onto Planet Aetheria.</span>
            </li>
            <li>
              <b>Choose your class</b>
              <span>Swordsman, Mage or Merchant. Subclasses open as your rank rises.</span>
            </li>
            <li>
              <b>Descend Terra</b>
              <span>The Architect&apos;s hundred-floor dungeon, a guardian every ten floors.</span>
            </li>
          </ol>
          <div>
            <Link href="/play" className="btn btn-gold btn-play">
              Create your Legend
            </Link>
            <FreeToPlay />
          </div>
        </div>
      </section>

      <div className="rule" />

      {/* ============ ARCHITECT ============ */}
      <section className="lede" id="architect">
        <div className="wrap">
          <div className="kicker">LORE — THE PREVIOUS GOG</div>
          <h2>Before this age, someone else ruled. Nobody knows what happened to them.</h2>
          <p>
            The galaxy remembers them by one title: <strong>The Architect</strong>. They built the dungeon networks running beneath Planet
            Terra and threading through every other core world — deliberate structures nobody has been able to replicate. They calibrated
            the mana density of all nine core planets. Every account agrees they were deeply purposeful. No account agrees on the purpose.
          </p>
          <p>
            In their final years, construction of the deepest dungeons accelerated. Witnesses describe urgency — as if building against a
            deadline, finishing something before they could leave. Then they were gone. No death, no body, no successor, no message.
          </p>
          <blockquote className="pull">
            “The one who opens this was always meant to.”
            <cite>
              Partial translation — the sealed door at the deepest floor of Terra&apos;s oldest dungeon. No Legend has reached it and
              returned.
            </cite>
          </blockquote>
          <p>
            Three factions formed around the question. The <strong>Seekers of the First Floor</strong> push deeper into Terra to reach the
            door; most don&apos;t survive, and the order refills constantly. The <strong>Continuationists</strong> in Aetheria&apos;s Grand
            Library argue the Architect ascended past Gog into something the Nexus has no name for. The <strong>Silenced</strong> believe
            the disappearance wasn&apos;t voluntary — and people who investigate their claims tend to stop investigating.
          </p>
        </div>
      </section>

      <div className="rule" />

      {/* ============ GALACTIC MAP ============ */}
      <section id="map">
        <div className="wrap">
          <div className="kicker">SYSTEM — SPACE TRAVEL</div>
          <div className="module">
            <div className="module-head">
              <h2>The nine core planets</h2>
              <p>
                Portal Gates, spaceships, or a mastered teleportation skill. Pick a world and make the jump — the mana readout tells you
                whether you&apos;d survive the arrival.
              </p>
            </div>
            <StarMap />
            <div className="map-hint">TIP — PRESS W ANYWHERE TO ENGAGE THE WARP DRIVE</div>
          </div>
        </div>
      </section>

      {/* ============ RACE SWITCH ============ */}
      <section id="races">
        <div className="wrap">
          <div className="kicker">SYSTEM — RACE-SWITCHING</div>
          <div className="module">
            <div className="module-head">
              <h2>One transformation. No reversal. Ever.</h2>
              <p>
                Every Legend begins human. Meeting the level, quest, and Nexium requirements unlocks a single permanent change — the Nexus
                binds it at the soul level. Choose a race below to see what it costs you.
              </p>
            </div>
            <RaceSwitch />
          </div>
        </div>
      </section>

      {/* ============ BUILD A LEGEND ============ */}
      <section id="build">
        <div className="wrap">
          <div className="kicker">SYSTEM — CLASSES &amp; STATS</div>
          <div className="module">
            <div className="module-head">
              <h2>Build a Legend</h2>
              <p>
                Pick a class, take a path, then allocate stat points by hand — the Nexus won&apos;t do it for you. Your class affinities
                make three of the ten stats grow faster from the same points.
              </p>
            </div>
            <BuildALegend />
          </div>
        </div>
      </section>

      {/* ============ RANKS ============ */}
      <section id="ranks">
        <div className="wrap">
          <div className="kicker">SYSTEM — RANK ADVANCEMENT</div>
          <div className="module">
            <div className="module-head">
              <h2>Two ladders, ten rungs each</h2>
              <p>
                Levels come from XP. Rank does not — every tier demands an XP gate, a rank trial, and a Nexium fee. A Legend may climb both
                ladders at once, and a few must.
              </p>
            </div>
            <div className="ladders">
              <div className="ladder">
                <h4>Martial Arts</h4>
                <div className="ld">All combatants — weapons, magic, every discipline.</div>
                <ol>
                  {MARTIAL_RANKS.map((r) => (
                    <li key={r.id}>{r.name}</li>
                  ))}
                </ol>
              </div>
              <div className="ladder">
                <h4>Alchemy</h4>
                <div className="ld">Spell creation, potion synthesis, enchantment forging, arcane engineering.</div>
                <ol>
                  {ALCHEMY_RANKS.map((r) => (
                    <li key={r.name}>{r.name}</li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="gog">
              <h4>Above both — the Gog</h4>
              <p>
                Top either ladder while holding at least fourth rank on the other and you may challenge for godhood over your realm. There
                are only four gods: the Man God, the Divine God, the Spirit God, the Demon Lord. Above all of them sits the Gog, who can
                take all four in their final forms at once — and whose Creator&apos;s Way stacks a new power buff every five minutes, up to
                five.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ============ PVP ============ */}
      <section id="pvp">
        <div className="wrap">
          <div className="kicker">SYSTEM — PVP &amp; CONSEQUENCES</div>
          <div className="module">
            <div className="module-head">
              <h2>Three kinds of ground</h2>
              <p>
                Where you stand decides what a fight costs. Kill an innocent Legend outside a duel or guild war and the galaxy posts a
                bounty on you.
              </p>
            </div>
            <div className="zones">
              <div className="zone safe">
                <div className="zt">TIER 01</div>
                <h4>Safe Zones</h4>
                <p>
                  Capital cities, training grounds, marketplaces — and all of Planet Elysium. Unsolicited attacks are nullified by the Nexus
                  itself. Carried loot can&apos;t be dropped or stolen. Duels still work if both sides consent, with no loot penalty.
                </p>
              </div>
              <div className="zone cont">
                <div className="zt">TIER 02</div>
                <h4>Contested Zones</h4>
                <p>
                  Most of the explorable galaxy. Anyone can attack anyone with no consent. The defeated drop a random selection of carried
                  items and some Nexium, but equipped gear and vault storage are protected. Full karma consequences apply.
                </p>
              </div>
              <div className="zone law">
                <div className="zt">TIER 03</div>
                <h4>Lawless Zones</h4>
                <p>
                  Terra&apos;s deepest zones, Tempest&apos;s open seas, all of Planet Abyss, and open space. Everything drops — equipped
                  gear included. No karma penalty whatsoever. The Nexus considers what happens there outside its jurisdiction.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="rule" />

      <section className="systems">
        <div className="wrap">
          <div className="systems-head">
            <h2>The rest of the machine</h2>
            <p>
              Every system feeds the others. Nexium moves between all of them, and mana decides where you&apos;re physically able to stand.
            </p>
          </div>
          <div className="sys-grid">
            <div className="sys-card" data-reveal>
              <h3>Dungeons</h3>
              <p>
                Floor-based towers running hundreds of levels deep, and open-world zones with no path and no fixed boss. No level gate at
                any entrance — a first-day Legend can walk into Terra&apos;s oldest dungeon. They won&apos;t survive it, but nothing stops
                them.
              </p>
            </div>
            <div className="sys-card" data-reveal>
              <h3>1-of-1 weapons</h3>
              <p>
                Legendary-tier dungeons hide weapons that exist exactly once in the galaxy. Bound on pickup, untradeable, unstealable. The
                moment one is claimed, every Legend in the Nexus learns the owner&apos;s name. That&apos;s the point.
              </p>
            </div>
            <div className="sys-card" data-reveal>
              <h3>Guilds</h3>
              <p>
                Five internal tiers from Recruit to Guild Master. Guilds claim territory by planting a flag, generate passive Nexium from
                it, and defend it through timed sieges. Declare war and both rosters flag against each other across every planet.
              </p>
            </div>
            <div className="sys-card" data-reveal>
              <h3>Skills</h3>
              <p>
                Four ways in: NPC instructors on Aetheria, skill drops from monsters, books and scrolls, and quest rewards. Skills level
                through use alone — no shortcut, no Nexium. Class-locked, unless the Nexus grants you the Grace of the Boundless.
              </p>
            </div>
            <div className="sys-card" data-reveal>
              <h3>Nexium</h3>
              <p>
                One currency across every planet and race. Earned from quests, monsters, trade, and crafting; seeded at launch and
                continuously injected through drops and economic events. Taxed and regulated by planetary governments and guilds.
              </p>
            </div>
            <div className="sys-card" data-reveal>
              <h3>Space combat</h3>
              <p>
                Own a ship and the void becomes navigable — and hostile. Pirate fleets hunt trade routes. Destroy a ship and its whole cargo
                drops. Survivors are ejected into space and have to reach a planet, get rescued, or teleport out.
              </p>
              <a className="try" href="#map">
                Open the map
              </a>
            </div>
            <div className="sys-card" data-reveal>
              <h3>Events</h3>
              <p>
                Invasions, boss raids, world bosses, guild wars, holiday festivals, and dynamic disasters that nobody schedules. The Nexus
                Surge doubles galaxy-wide XP for a full day, and nobody knows when it&apos;s coming.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="rule" />

      <section className="lede" id="counts">
        <div className="wrap">
          <div className="kicker">AT A GLANCE</div>
          <h2>The shape of the galaxy</h2>
          <div className="stats">
            <div className="stat">
              <div className="n">
                <span data-count="9">0</span>
              </div>
              <div className="l">Core planets</div>
            </div>
            <div className="stat">
              <div className="n">
                <span data-count="5">0</span>
              </div>
              <div className="l">Races you can become</div>
            </div>
            <div className="stat">
              <div className="n">
                <span data-count="10">0</span>
              </div>
              <div className="l">Core stats, allocated by hand</div>
            </div>
            <div className="stat">
              <div className="n">
                <span data-count="20">0</span>
              </div>
              <div className="l">Rank tiers across both ladders</div>
            </div>
            <div className="stat">
              <div className="n">
                <span data-count="1">0</span>
              </div>
              <div className="l">Gog at the top</div>
            </div>
          </div>
        </div>
      </section>

      <div className="rule" />

      <section className="roadmap">
        <div className="wrap">
          <h2>Where it&apos;s launching</h2>
          <ul className="steps" id="steps">
            <li className="fill" id="stepsFill" aria-hidden="true" />
            <li className="active">
              <span className="dot">I</span>
              <div>
                <div className="tag mono">IN DEVELOPMENT</div>
                <h3>Roblox — first</h3>
                <p>
                  Eternal Nexus launches first on Roblox, where the core systems and the Architect storyline are built and tested with real
                  Legends.
                </p>
              </div>
            </li>
            <li>
              <span className="dot">II</span>
              <div>
                <div className="tag mono">NEXT</div>
                <h3>The main game</h3>
                <p>A standalone version built from what the Roblox release proves out, expanding past what the platform allows.</p>
              </div>
            </li>
            <li>
              <span className="dot">III</span>
              <div>
                <div className="tag mono">AFTER</div>
                <h3>Steam, Xbox &amp; beyond</h3>
                <p>Wider platform release once the main game is ready — bringing Eternal Nexus to PC and console players outside Roblox.</p>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <section className="final-cta">
        <div className="wrap">
          <h2>The Nexus is calling.</h2>
          <p>Start human on Aetheria tonight, right here in your browser.</p>
          <Link href="/play" className="btn btn-gold btn-play">
            Play Echoes free
          </Link>
          <FreeToPlay />
        </div>
      </section>

      <SiteFooter />
    </SiteShell>
  );
}

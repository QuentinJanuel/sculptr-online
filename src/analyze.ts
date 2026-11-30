/**
 * What co-op needs to know about the game's code: which object is the player's bullet, which
 * objects react to being shot, which of those save the game, how the R key reloads, and whether the
 * player has a double jump to give back. All of it is optional: a feature whose fact is missing is
 * simply not there.
 */

import { type Block, type CallExpr, type Expr, type GameContent, highestArgument, walk } from "@sculptr/sdk";
import type { SaveModel } from "@sculptr/detect";
import type { PlayerModel } from "./player";

export interface CoopModel {
  bullet: string | null;
  /** Objects with a collision event against the bullet, saves excluded. */
  targets: string[];
  /** Objects a friend's shot must never touch. */
  saves: string[];
  /** GML that reloads the player's save, as the game's R key does. */
  reload: string | null;
  /** The player's own variable that says it may jump again in mid-air. */
  airJump: string | null;
  /** The game's own script that kills the player, run as the player. */
  kill: string | null;
  /** For a game that keeps the dead player around: its own variable saying so. */
  deadVar: string | null;
}

const BULLET_NAME = /^(obj_?|o_?)?(player_?|kid_?)?bullet$/iu;
const SAVE_NAME = /save/iu;
/** Where a game exposes no event code (Studio): what is likely shot, by name. */
const TARGET_NAME = /boss(?!.*(bullet|cherry|attack|shot|spawn|control))|switch|button|shootable/iu;
const LOAD_NAME = /^(scr_?)?(savedata_?load|load_?game|load)$/iu;
const AIR_JUMP = /^(d_?jump|double_?jump|can_?d(ouble)?_?jump)$/iu;
/** `objSave.Collision_11` on GameMaker 8; Studio may prefix `gml_Object_` and use underscores. */
const EVENT = /^(?:gml_Object_)?(.+?)[._](Collision|KeyPress|Other)_(\d+)$/u;
const KILL_NAME = /^(scr_?)?(kill_?player|player_?kill|player_?die|player_?death)$/iu;
const DEAD_VAR = /^(is_?)?dead$/iu;
const R_KEY = 82;
/** `event_user(n)` is `Other_(10 + n)`. */
const USER_EVENT = 10;

const calls = function* (block: Block): Generator<CallExpr> {
  const expr = function* (e: Expr): Generator<CallExpr> {
    if (e.k === "call") {
      yield e;
      for (const arg of e.args) yield* expr(arg);
    } else if (e.k === "op") for (const arg of e.args) yield* expr(arg);
  };
  for (const stmt of walk(block)) {
    if (stmt.k === "call") yield* expr(stmt.call);
    else if (stmt.k === "assign") yield* expr(stmt.value);
    else if (stmt.k === "if") yield* expr(stmt.cond);
  }
};

const assetName = function (e: Expr | undefined, content: GameContent): string | null {
  if (!e) return null;
  if (e.k === "asset") return e.name;
  if (e.k === "number") return content.objects[e.value]?.name || null;
  return null;
};

const findBullet = function (content: GameContent): number {
  const named = content.objects.findIndex((object) => BULLET_NAME.test(object.name));
  if (named >= 0) return named;
  // The shape every I Wanna shoot script has: `if (instance_number(b) < 4) instance_create(x, y, b)`.
  const blocks = [...content.scripts.map((s) => s.body), ...content.events.map((e) => e.body)];
  for (const block of blocks) {
    for (const stmt of walk(block)) {
      if (stmt.k !== "if") continue;
      const counted: string[] = [];
      const look = (e: Expr): void => {
        if (e.k === "call" && e.name === "instance_number") {
          const name = assetName(e.args[0], content);
          if (name) counted.push(name);
        } else if (e.k === "op") e.args.forEach(look);
      };
      look(stmt.cond);
      for (const call of calls(stmt.then)) {
        const made = call.name === "instance_create" ? assetName(call.args[2], content) : null;
        if (made && counted.includes(made) && /bullet|shot/iu.test(made)) {
          return content.objects.findIndex((object) => object.name === made);
        }
      }
    }
  }
  return -1;
};

export const analyze = function (
  content: GameContent,
  player: PlayerModel,
  saves: SaveModel | null,
): CoopModel {
  const bulletIndex = findBullet(content);
  const bullet = content.objects[bulletIndex]?.name ?? null;

  // Scripts that save: the ones holding the lines detect found, and whatever calls those.
  const writes = new Set(saves?.positionWrites ?? []);
  const saving = new Set(
    content.scripts.filter((s) => [...walk(s.body)].some((stmt) => writes.has(stmt))).map((s) => s.name),
  );
  const callsSave = (block: Block) =>
    [...calls(block)].some((call) => saving.has(call.name) || /^(scr_?)?(save_?game|savedata_?save)$/iu.test(call.name));
  for (let grew = true; grew; ) {
    grew = false;
    for (const script of content.scripts) {
      if (!saving.has(script.name) && callsSave(script.body)) {
        saving.add(script.name);
        grew = true;
      }
    }
  }

  const events = content.events.flatMap((event) => {
    const match = EVENT.exec(event.name);
    return match ? [{ object: match[1]!, kind: match[2]!, n: Number(match[3]), body: event.body }] : [];
  });

  const targets: string[] = [];
  const saveObjects = new Set(
    content.objects.map((o) => o.name).filter((name) => SAVE_NAME.test(name)),
  );
  for (const hit of events) {
    if (hit.kind !== "Collision" || hit.n !== bulletIndex) continue;
    const userEvents = [...calls(hit.body)]
      .filter((call) => call.name === "event_user" && call.args[0]?.k === "number")
      .map((call) => USER_EVENT + (call.args[0] as { value: number }).value);
    const reached = [
      hit.body,
      ...events
        .filter((e) => e.object === hit.object && e.kind === "Other" && userEvents.includes(e.n))
        .map((e) => e.body),
    ];
    if (reached.some(callsSave)) saveObjects.add(hit.object);
    targets.push(hit.object);
  }

  if (events.length === 0) {
    targets.push(...content.objects.map((o) => o.name).filter((name) => TARGET_NAME.test(name)));
  }

  const onR = events.find((e) => e.kind === "KeyPress" && e.n === R_KEY);
  // Else the script an engine reloads with: known by what detect saw it do, or by its name and the
  // room change in it. Only one that takes no arguments, which this can call as the game does.
  const load = content.scripts.find(
    (s) =>
      (saves?.loads.includes(s.name) ||
        (LOAD_NAME.test(s.name) && [...calls(s.body)].some((call) => call.name === "room_goto"))) &&
      highestArgument(s.body) < 0,
  );
  const reload = onR
    ? `with (${onR.object}) event_perform(ev_keypress, ${R_KEY});`
    : load
      ? `${load.name}();`
      : null;

  // The player's variables, as its Create event and the scripts that one calls set them: reading
  // one that was never set stops a GameMaker 8 game.
  let airJump: string | null = null;
  let deadVar: string | null = null;
  const seen = new Set<string>();
  const created = (block: Block): void => {
    for (const stmt of walk(block)) {
      if (stmt.k !== "assign" || stmt.target.k !== "var" || stmt.target.scope !== "self") continue;
      if (AIR_JUMP.test(stmt.target.name)) airJump = stmt.target.name;
      if (DEAD_VAR.test(stmt.target.name)) deadVar = stmt.target.name;
    }
    for (const call of calls(block)) {
      const script = content.scripts.find((s) => s.name === call.name);
      if (script && !seen.has(script.name)) {
        seen.add(script.name);
        created(script.body);
      }
    }
  };
  for (const object of content.objects) {
    if (player.objects.includes(object.name)) created(object.events.create ?? []);
  }

  const kill = content.scripts.find((s) => KILL_NAME.test(s.name) && highestArgument(s.body) < 0);

  const objects = new Set(content.objects.map((o) => o.name));
  return {
    bullet,
    targets: targets.filter((name) => objects.has(name) && !saveObjects.has(name)).slice(0, 40),
    saves: [...saveObjects].filter((name) => objects.has(name)),
    reload,
    airJump,
    kill: kill?.name ?? null,
    deadVar,
  };
};

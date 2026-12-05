/**
 * The JavaScript half of co-op (`coop.ts` is the game half): what the game says goes to the room,
 * what the room says is checked and handed to the game, and who is ready is counted here.
 *
 * Everything on the wire is `"<kind> <numbers...>"` (a `pop` also names the rescuer, a `shot` whose
 * bubble was hit). Another
 * player's copy is not trusted: only finite numbers ever reach the game.
 */

import { gameMakerKey, type Mod } from "@sculptr/sdk";
import type { CoopText } from "./coop-text";
import { SLOTS, WORDS } from "./coop";
import type { Connection } from "./net";
import { play, type Sound } from "./sfx";

export interface CoopPeer {
  id: string;
  name: string;
  slot: number | null;
  shown: boolean;
  /** The last room they reported a position in. */
  room: number | null;
}

export interface CoopSettings {
  shots: boolean;
  bubble: boolean;
  bounce: boolean;
  /** Whether a cross is drawn where a friend died. */
  marks: boolean;
  sounds: boolean;
  bubbleKey: string;
  readyKey: string;
}

export interface Session {
  /** Settings or language changed, or the game (re)started. */
  refresh(): void;
  received(from: CoopPeer, data: string): void;
  welcome(id: string): void;
  /** A peer moved, arrived or left. */
  changed(peer: CoopPeer, previousRoom: number | null): void;
  /** The room this player is in. */
  moved(room: number): void;
}

const round = (value: number): string => String(Math.round(value * 100) / 100);

const numbers = (parts: readonly string[], count: number): number[] | null => {
  if (parts.length !== count) return null;
  const values = parts.map(Number);
  return values.every((value) => Number.isFinite(value) && Math.abs(value) < 1e12) ? values : null;
};

export const startSession = function (
  mod: Mod,
  options: {
    connection: () => Connection | null;
    peers: () => CoopPeer[];
    me: () => string;
    settings: () => CoopSettings;
    t: () => CoopText;
    /** Hand the game a fixed or changing line of text, as the handle of its picture. */
    picture: (text: string) => string;
    note: (text: string) => void;
    tally: (deaths: number, rescues: number) => void;
  },
): Session {
  let myId = "";
  let myRoom: number | null = null;
  let deaths = 0;
  let rescues = 0;
  let mine = false;
  const ready = new Set<string>();

  const say = (data: string) => options.connection()?.send({ t: "mod", d: data });
  const roommates = () => options.peers().filter((peer) => myRoom !== null && peer.room === myRoom);
  const bySlot = (slot: number) => options.peers().find((peer) => peer.slot === slot);

  const go = (seed: number) => {
    mine = false;
    ready.clear();
    mod.send("coopHud", "");
    mod.send("coopGo", String(seed));
  };

  const count = () => {
    const here = roommates();
    const agreed = here.filter((peer) => ready.has(peer.id)).length + (mine ? 1 : 0);
    if (agreed === 0) return mod.send("coopHud", "");
    const total = here.length + 1;
    const { readyKey } = options.settings();
    mod.send(
      "coopHud",
      options.picture(options.t().ready(agreed, total, readyKey.replace(/^Key/u, ""))),
    );
    // One player calls it, so everyone gets the same numbers: the lowest id among those here.
    if (agreed === total && total > 1 && [myId, ...here.map((peer) => peer.id)].sort()[0] === myId) {
      const seed = 1 + Math.floor(Math.random() * 1_000_000_000);
      say(`go ${seed}`);
      go(seed);
    }
  };

  const tally = () => options.tally(deaths, rescues);
  const sound = (name: Sound) => {
    if (options.settings().sounds) play(name);
  };

  const rescued = (who: string, whom: string, x: number, y: number) => {
    rescues += 1;
    tally();
    sound("pop");
    mod.send("coopBurst", `${round(x)} ${round(y)}`);
    options.note(options.t().rescued(who, whom));
  };

  const refresh = () => {
    const s = options.settings();
    const key = (code: string) => gameMakerKey(code);
    mod.send(
      "coopCfg",
      [Number(s.shots), Number(s.bubble), Number(s.bounce), key(s.bubbleKey), key(s.readyKey), Number(s.marks)].join(" "),
    );
    const bubbleKey = s.bubbleKey.replace(/^Key/u, "");
    const words: Record<(typeof WORDS)[number], string> = {
      rescue: options.t().rescue,
      fly: options.t().fly(bubbleKey),
    };
    WORDS.forEach((word, index) => {
      mod.send("coopWord", `${index} ${options.picture(words[word])}`);
    });
  };

  mod.on("coopReady", refresh);
  mod.on("coopFire", (payload) => say(`f ${payload}`));
  mod.on("coopHit", (payload) => say(`l ${payload}`));
  // The same for a shot that flew on; a kind of its own, which older versions ignore.
  mod.on("coopThrough", (payload) => say(`t ${payload}`));
  mod.on("coopPing", (payload) => {
    sound("ping");
    say(`p ${payload}`);
  });
  mod.on("coopSfx", (name) => sound(name as Sound));
  // "<slot>": one of my bullets reached the bubble of whoever is in that slot.
  mod.on("coopShoot", (slot) => {
    const peer = bySlot(Number(slot));
    if (peer) say(`shot ${peer.id}`);
  });
  mod.on("coopToggleReady", () => {
    mine = !mine;
    say(`r ${Number(mine)}`);
    count();
  });
  mod.on("coopDied", (payload) => {
    const at = numbers(payload.split(" "), 2);
    if (!at) return;
    deaths += 1;
    tally();
    say(`d ${payload}`);
  });
  // "<slot> <x> <y>": this player's bubble was popped by whoever is in that slot.
  mod.on("coopPopped", (payload) => {
    const popped = numbers(payload.split(" "), 3);
    if (!popped) return;
    const [slot, x, y] = popped as [number, number, number];
    const by = bySlot(slot);
    if (!by) return;
    say(`pop ${by.id} ${round(x)} ${round(y)}`);
    rescued(by.name, options.me(), x, y);
  });

  const sizes: Record<string, number> = { f: 5, l: 8, t: 8, p: 2, d: 2, r: 1, go: 1 };

  return {
    refresh,
    welcome(id) {
      myId = id;
      mine = false;
      ready.clear();
      mod.send("coopHud", "");
    },
    moved(room) {
      if (room === myRoom) return;
      myRoom = room;
      mine = false;
      ready.clear();
      count();
    },
    changed(peer, previousRoom) {
      if (peer.room === previousRoom) return;
      ready.delete(peer.id);
      // Someone just arrived: they have not heard that this player is ready.
      if (mine && peer.room === myRoom) say("r 1");
      if (mine || ready.size > 0) count();
    },
    received(from, data) {
      const [kind = "", ...parts] = data.split(" ");
      if (kind === "shot") {
        if (parts[0] === myId && from.slot !== null) mod.send("coopShot", String(from.slot));
        return;
      }
      if (kind === "pop") {
        const [id = "", ...rest] = parts;
        const at = numbers(rest, 2);
        const by = id === myId ? options.me() : options.peers().find((peer) => peer.id === id)?.name;
        if (at && by !== undefined) rescued(by, from.name, at[0]!, at[1]!);
        return;
      }
      const size = sizes[kind];
      const values = size === undefined ? null : numbers(parts, size);
      if (!values) return;
      const args = values.map(round).join(" ");
      if (kind === "d") {
        deaths += 1;
        tally();
        mod.send("coopGrave", args);
      } else if (kind === "r") {
        if (values[0]) ready.add(from.id);
        else ready.delete(from.id);
        count();
      } else if (kind === "go") {
        // A Ready restarts the room it was called in, never one somebody has just moved to.
        if (from.room === myRoom) go(values[0]!);
      } else if (from.slot !== null && from.shown && from.slot < SLOTS) {
        if (kind === "p") {
          sound("ping");
          mod.send("coopLook", `${from.slot} ${args}`);
        } else if (options.settings().shots) {
          if (kind === "f") mod.send("coopGhost", `${from.slot} ${args}`);
          else mod.send("coopLand", `${from.slot} ${args} ${kind === "t" ? 1 : 0}`);
        }
      }
    },
  };
};

import { useEffect, useRef, useState } from "react";
import type { EventRow, Result } from "../supabase/functions/mesa/dice.ts";
import { successes } from "../supabase/functions/mesa/engine.ts";

const key = "mn.dados.som";
const notes = [392, 493.88, 587.33, 783.99, 987.77];
function melody(r: Result) {
  if (r.kind === "coin") return r.side === "cara" ? [880, 1320] : [784, 1175];
  if (r.kind === "mnemosyne") {
    if (r.roll.phase === "choose-loss" || r.roll.dice.some((d) => d.lost)) {
      return [294, 220];
    }
    const level = Math.max(1, ...successes(r.roll.dice).map((g) => g.level));
    if (level > 1) return notes.slice(0, level - 1);
  }
  return [262];
}

// Only a local gesture can arm a cue. History, reconnects and remote rolls stay silent.
export function useRollSound(mine: EventRow | null) {
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const context = useRef<AudioContext | null>(null);
  const pending = useRef<number | null>(null);
  function play(pitches: number[]) {
    try {
      const audio = context.current ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume().catch(() => {});
      const now = audio.currentTime;
      pitches.forEach((pitch, i) => {
        const t = now + i * .058,
          voice = audio.createOscillator(),
          env = audio.createGain();
        voice.type = "sine";
        voice.frequency.setValueAtTime(pitch * 1.03, t);
        voice.frequency.exponentialRampToValueAtTime(pitch, t + .03);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(.047, t + .006);
        env.gain.exponentialRampToValueAtTime(.0001, t + .18);
        voice.connect(env).connect(audio.destination);
        voice.start(t);
        voice.stop(t + .19);
      });
    } catch {
      /* Audio may be blocked by the device. Rolls remain available. */
    }
  }
  function toggle() {
    setEnabled(!enabled);
    pending.current = null;
    if (!enabled) play([523, 784]);
    try {
      localStorage.setItem(key, enabled ? "0" : "1");
    } catch { /* Session only. */ }
  }
  function start() {
    if (!enabled) return;
    pending.current = mine?.seq ?? 0;
    play([180, 245]);
  }
  useEffect(() => {
    if (mine && pending.current !== null && mine.seq > pending.current) {
      pending.current = null;
      if (
        !document.hidden && mine.result.kind !== "roulette" &&
        mine.step !== "lose"
      ) play(melody(mine.result));
    }
  }, [mine]);
  useEffect(() => () => {
    void context.current?.close().catch(() => {});
    context.current = null;
  }, []);
  return {
    enabled,
    toggle,
    start,
    cancel: () => {
      pending.current = null;
    },
  };
}

import { type Params, uuid, valid } from "../supabase/functions/mesa/dice.ts";
import { persist, read } from "./local";
import type { PickRoll } from "./RollTools";
export type Packet = {
  picker?: PickRoll;
  context?: { test?: string; replaces?: string; label: string };
  request: string;
  params: Params;
  action: "roll";
};
export function pendingRoll(prefix: string, uid: string): Packet | null {
  try {
    try {
      const legacy = "mn.jogada." + uid, old = sessionStorage.getItem(legacy);
      if (old) {
        const packet = JSON.parse(old);
        if (
          packet?.action === "roll" &&
          persist(prefix + packet.request, { packet, time: Date.now() })
        ) sessionStorage.removeItem(legacy);
      }
    } catch {
      /* Damaged session data cannot prevent reading the durable queue. */
    }
    const records = Object.keys(localStorage).filter((k) =>
      k.startsWith(prefix)
    ).flatMap((k) => {
      const r = read<{ packet: Packet; time: number } | null>(k, null);
      if (
        !r || !Number.isFinite(r.time) || Date.now() - r.time > 86400000 ||
        r.packet?.action !== "roll" || !uuid(r.packet.request) ||
        !valid(r.packet.params) ||
        k !== prefix + r.packet.request
      ) {
        persist(k, undefined);
        return [];
      }
      return [r];
    });
    return records.sort((a, b) => a.time - b.time)[0]?.packet ?? null;
  } catch {
    return null;
  }
}

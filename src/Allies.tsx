import { Icon, Portrait } from "./Icons";
import { RichTextView } from "./RichTextView";
import { usePortraitFlow } from "./usePortraitFlow";
import { Meter } from "./Resources";
import type { Card, Value, ResourceChange } from "./useSheets";

export const traits = ["Físico", "Reflexos", "Presença", "Foco", "Instinto"];
export const baseTraits: Card = {
  stat0: 3,
  stat1: 3,
  stat2: 3,
  stat3: 3,
  stat4: 3,
};
export const hasVehicle = (f: Record<string, Value>) =>
  !f.vehicleHidden &&
  [
    "vehicle",
    "vehicleType",
    "vehicleDescription",
    "speed",
    "shield",
  ].some((k) =>
    k === "shield" ? Object.keys(f.shield ?? {}).length > 0 : !!f[k]
  );

export function Traits(
  { data, set }: { data: Card; set?: (patch: Card) => void },
) {
  return (
    <div className="ally-traits">
      {traits.map((title, i) => {
        const k = "stat" + i;
        const value = Math.max(2, Math.min(9, Number(data[k] ?? 3)));
        return (
          <div key={k} className="ally-score">
            <div>
              <strong>{title}</strong>
              <output aria-label={title}>{value}</output>
            </div>
            <div>
              {set && (
                <button
                  type="button"
                  aria-label={"Diminuir " + title}
                  disabled={value <= 2}
                  onClick={() => set({ [k]: value - 1 })}
                >
                  −
                </button>
              )}
              <span aria-hidden="true">
                {Array.from({ length: value }, (_, n) => <i key={n} />)}
              </span>
              {set && (
                <button
                  type="button"
                  aria-label={"Aumentar " + title}
                  disabled={value >= 9}
                  onClick={() => set({ [k]: value + 1 })}
                >
                  +
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Ally(
  { data, companion = false, change }: {
    data: Card;
    companion?: boolean;
    change?: (n: number) => void;
  },
) {
  const profile = usePortraitFlow(!!data.portrait);
  return (
    <div className="ally-content">
      <div ref={profile} className={"ally-profile" + (data.portrait ? " has-portrait" : "")}>
        {!!data.portrait && <Portrait value={data.portrait} fallback={String(data.name ?? "").charAt(0)} />}
        <div className="ally-relations">
      {Object.entries({
        bond: "Vínculo",
        aid: "Auxílio",
        flaw: "Defeito",
        specialty: "Especialização",
      }).map(([k, title]) =>
        data[k]
          ? (
            <div key={k}>
              <small>{title}</small>
              <RichTextView value={String(data[k])} />
            </div>
          )
          : null
      )}
        </div>
      </div>
      {companion && (
        <>
          <Traits data={data} />
          <Meter
            title="Fôlego perdido"
            value={Number(data.loss ?? 0)}
            max={Number(data.maximum ?? 3)}
            tint="red"
            change={change}
          />
        </>
      )}
    </div>
  );
}

export function VehicleStatus(
  { data, change, hideSpeed, recent }: {
    recent?: (field:string) => ResourceChange | undefined;
    hideSpeed?: boolean;
    data: Record<string, Value>;
    change?: (k: string, v: Value) => void;
  },
) {
  const shield = (data.shield ?? {}) as Card;
  return (
    <div className="vehicle-status">
      {!hideSpeed && (
        <Meter
          title="Velocidade atual"
          variant="speed"
          recent={recent?.("vehicleSpeed")}
          max={6}
          tint="mint"
          value={typeof data.vehicleSpeed === "number"
            ? data.vehicleSpeed
            : Number(data.speed ?? 0)}
          change={change ? (v) => change("vehicleSpeed", v) : undefined}
        />
      )}
      <Meter
        title="Blindagem perdida"
        variant="shield"
        recent={recent?.("shield")}
        max={Number(shield.maximum ?? (shield.armored ? 6 : 3))}
        value={Number(shield.loss ?? 0)}
        tint="red"
        change={change
          ? (v) => change("shield", { ...shield, loss: v })
          : undefined}
      />
    </div>
  );
}

export function VehicleTypeIcon({type}: {type:string}) {
  const t = type.toLowerCase();
  const id = /moto/.test(t) ? 317 : /barco|embarca/.test(t) ? 1959 : /aero|helic|avião/.test(t) ? 1148 : /pesado|caminh|tanque/.test(t) ? 2180 : /auto|carro/.test(t) ? 660 : null;
  return id === null ? null : <Icon value={"gi" + id}/>;
}

import { Meter } from "./Resources";
import type { Card, Value } from "./useSheets";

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
    "vehicleIcon",
    "vehicleType",
    "vehicleCapacity",
    "vehicleMods",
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
        return (
          <Meter
            key={k}
            title={title}
            value={Number(data[k] ?? 3)}
            max={3}
            compact
            change={set ? (v) => set({ [k]: v }) : undefined}
          />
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
  return (
    <div className="ally-content">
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
              <p>{data[k]}</p>
            </div>
          )
          : null
      )}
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
  { data, change, hideSpeed }: {
    hideSpeed?: boolean;
    data: Record<string, Value>;
    change?: (k: string, v: Value) => void;
  },
) {
  const shield = (data.shield ?? {}) as Card;
  return (
    <>
      {!hideSpeed && (
        <Meter
          title="Velocidade atual"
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
        max={Number(shield.maximum ?? (shield.armored ? 6 : 3))}
        value={Number(shield.loss ?? 0)}
        tint="red"
        change={change
          ? (v) => change("shield", { ...shield, loss: v })
          : undefined}
      />
    </>
  );
}

import { capacities } from "./Resources";
export const attributes = [
  ["Físico", "Resistência", "Luta", "Força", "Acrobacia"],
  ["Reflexos", "Sangue-frio", "Pilotagem", "Pontaria", "Sobrevivência"],
  ["Presença", "Sedução", "Liderança", "Lábia", "Estilo"],
  ["Foco", "Investigação", "Tecnologia", "Cuidados", "Conhecimento"],
  ["Instinto", "Percepção", "Destreza", "Furtividade", "Manha de Rua"],
];
export const defaults: Record<string, number> = {
  ...capacities,
  hero: 1,
  adrenaline: 1,
  bullets: 1,
  ego: 1,
  limit: 12,
  cash: 200,
};

export function initialValue(field: string, example: unknown) {
  if (field.includes(":")) return null;
  if (field in defaults) return defaults[field];
  if (/^stat/.test(field)) return field.endsWith("0") ? 2 : 1;
  if (field === "vehicleSpeed") return "";
  return typeof example === "boolean"
    ? false
    : typeof example === "string"
    ? ""
    : typeof example === "object"
    ? {}
    : 0;
}

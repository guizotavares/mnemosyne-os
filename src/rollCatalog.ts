export const attributes = [
  ["Físico", "Resistência", "Luta", "Força", "Acrobacia"],
  ["Reflexos", "Sangue-frio", "Pilotagem", "Pontaria", "Sobrevivência"],
  ["Presença", "Sedução", "Liderança", "Lábia", "Estilo"],
  ["Foco", "Investigação", "Tecnologia", "Cuidados", "Conhecimento"],
  ["Instinto", "Percepção", "Destreza", "Furtividade", "Manha de Rua"],
];
export const skills = attributes.flatMap((group, i) =>
  group.slice(1).map((name, j) => ({ name, key: "stat" + i + (j + 1) }))
);

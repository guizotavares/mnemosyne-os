// Opt-in, synthetic data for responsive browser regressions in scene and sheet.
export const portrait = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAcFBQYFBQcGBgYIBwcICxIMCwsLCxYQERAaFxsbGhcZGRwhJC4nICIsIxkZJTIpLDAxMDgwICQ5PTgyPC4zMDL/2wBDAQcHBwsJCxUNCzkxIzEzMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAT/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCYAHL/2Q==";
export const narrative = "Texto de exemplo sobre uma missão da equipe. ".repeat(7);
export const companion = {
  name: "Companheira de teste", portrait, bond: "Confiança", aid: narrative,
  flaw: narrative, specialty: "Observação", stat0: 6, stat1: 4, stat2: 3,
  stat3: 5, stat4: 2, maximum: 6, loss: 1,
};
export const vehicle = {
  vehicle: "Veículo de teste", vehicleType: "Carro",
  speed: 2, vehicleSpeed: 4, shield: { maximum: 6, loss: 2, armored: true },
};

// Deliberately put the next label near the bottom of the portrait, as in a narrow sheet.
export const boundaryCompanion = {
  ...companion, bond: "asdasd", aid: "asdasdasdasd".repeat(6),
  flaw: "sdasdasdasd".repeat(10), specialty: "sdasdasdasdasda",
};

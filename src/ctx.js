// Shared app state + navigation helpers.
export const ctx = {
  api: null, // Xtream client for the signed-in account
  router: null,
  lastCat: {}, // last category per section, for this session
  version: '1.0.0',
};

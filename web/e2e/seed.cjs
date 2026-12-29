// Gives a test server's new data folder the setup guide as done, so that it does not cover the
// tests (guide.e2e.ts tests it). Run before the server: node web/e2e/seed.cjs [folder].
const path = require('path');
const { openStore } = require('../../store');

const store = openStore(path.join(process.argv[2] || process.env.GLARING_DATA, 'glaring.db'));
store.saveSettings({ set: { setupGuide: 'done' } });
store.close();

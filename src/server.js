const { openDb } = require('./db');
const { createApp, bootstrapOwner } = require('./app');

const db = openDb();
bootstrapOwner(db);
const port = Number(process.env.PORT) || 3000;
createApp(db).listen(port, () => console.log(`BODI Transport listening on :${port}`));

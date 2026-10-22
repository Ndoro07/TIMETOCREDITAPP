require('./config/environment');
const { createApp } = require('./app');
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535');
// Local development only; do not expose the database diagnostic publicly.
const server = createApp().listen(port, '127.0.0.1', () => {
  console.log(`Library Learning Services and Credits System listening on port ${port}`);
});
server.on('error', (error) => { console.error(error.message); process.exitCode = 1; });

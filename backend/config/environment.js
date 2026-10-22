const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

function booleanSetting(name, fallback) {
  const value = process.env[name];
  if (value === undefined) return fallback;
  if (value !== 'true' && value !== 'false') throw new Error(`${name} must be true or false`);
  return value === 'true';
}

function databaseConfig() {
  const required = ['DB_SERVER', 'DB_INSTANCE', 'DB_NAME', 'DB_ODBC_DRIVER'];
  for (const name of required) {
    if (!process.env[name]) throw new Error(`Missing configuration: ${name}`);
  }
  // Quote ODBC attribute values so delimiters cannot change connection settings.
  const quote = (value) => `{${value.replace(/}/g, '}}')}}`;
  return {
    connectionString: [
      `Driver=${quote(process.env.DB_ODBC_DRIVER)}`,
      `Server=${quote(`${process.env.DB_SERVER}\\${process.env.DB_INSTANCE}`)}`,
      `Database=${quote(process.env.DB_NAME)}`,
      'Trusted_Connection=Yes',
      `Encrypt=${booleanSetting('DB_ENCRYPT', true) ? 'Yes' : 'No'}`,
      `TrustServerCertificate=${booleanSetting('DB_TRUST_SERVER_CERTIFICATE', false) ? 'Yes' : 'No'}`,
    ].join(';') + ';',
    connectionTimeout: 10000,
    requestTimeout: 10000,
    pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
  };
}

module.exports = { databaseConfig };

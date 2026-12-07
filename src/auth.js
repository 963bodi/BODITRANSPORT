const crypto = require('node:crypto');

const PERMISSIONS = {
  owner: ['*'],
  admin: ['regions', 'quotes', 'users', 'audit', 'finance'],
  operations: ['quotes', 'regions'],
  accounting: ['finance'],
};
const ROLES = Object.keys(PERMISSIONS);
const can = (role, perm) => (PERMISSIONS[role] || []).some((p) => p === '*' || p === perm);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString('hex')}:${h.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [s, h] = stored.split(':');
  const calc = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

module.exports = { PERMISSIONS, ROLES, can, hashPassword, verifyPassword, sha };

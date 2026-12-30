import { verifyPassword } from '../shared/password.js';
import { query } from './db.js';

export async function authenticate(username, password) {
  const normalized = String(username ?? '').trim().toLowerCase();
  if (!normalized || !password) return null;

  const result = await query(
    `SELECT id, username, password_hash, role, full_name, client_id, is_active
     FROM users
     WHERE username = $1
     LIMIT 1`,
    [normalized],
  );
  const user = result.rows[0];
  if (!user || !user.is_active) return null;
  if (!verifyPassword(password, user.password_hash)) return null;

  return {
    id: user.id,
    username: user.username,
    role: user.role,
    fullName: user.full_name,
    clientId: user.client_id,
  };
}

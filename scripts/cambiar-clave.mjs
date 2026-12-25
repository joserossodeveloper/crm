// Asigna una contraseña nueva a un usuario cuando nadie puede entrar a Ajustes > Equipo.
// Uso:  DATABASE_URL=postgres://... node scripts/cambiar-clave.mjs correo@empresa.com nueva-contraseña
// Sin DATABASE_URL usa la base local de .data/pg (detén antes el CRM).
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";

const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error("Uso: node scripts/cambiar-clave.mjs correo nueva-contraseña (mínimo 8 caracteres)");
  process.exit(1);
}

async function connect() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    return { query: (sql, params) => client.query(sql, params), close: () => client.end() };
  }
  const dir = process.env.PGLITE_DIR ?? ".data/pg";
  if (!existsSync(dir)) throw new Error("Define DATABASE_URL: no hay una base de datos local.");
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(dir);
  return { query: (sql, params) => client.query(sql, params), close: () => client.close() };
}

const salt = randomBytes(16);
const hash = `scrypt:${salt.toString("base64")}:${scryptSync(password, salt, 64).toString("base64")}`;
const db = await connect();
const { rows } = await db.query("update users set password_hash = $1, active = true where email = $2 returning id, name", [
  hash,
  email.trim().toLowerCase(),
]);
if (rows[0]) await db.query("delete from sessions where user_id = $1", [rows[0].id]);
await db.query("delete from login_attempts", []);
await db.close();
console.log(rows[0] ? `Listo: ${rows[0].name} ya puede entrar con la contraseña nueva.` : "No hay ningún usuario con ese correo.");
process.exit(rows[0] ? 0 : 1);

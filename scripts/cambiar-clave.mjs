// Asigna una contraseña nueva cuando alguien no puede entrar.
//   Panel de la plataforma:  node scripts/cambiar-clave.mjs correo nueva-contraseña
//   Usuario de una empresa:  node scripts/cambiar-clave.mjs correo nueva-contraseña direccion-de-la-empresa
// Usa DATABASE_URL. Sin ella, la base local de .data/pg (detén antes el CRM).
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";

const [email, password, slug] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error("Uso: node scripts/cambiar-clave.mjs correo nueva-contraseña [empresa]   (mínimo 8 caracteres)");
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
const who = email.trim().toLowerCase();
const db = await connect();

async function change() {
  if (!slug) {
    const { rows } = await db.query("update plataforma.admins set password_hash = $1 where email = $2 returning id, name", [hash, who]);
    if (!rows[0]) return null;
    await db.query("delete from plataforma.admin_sessions where admin_id = $1", [rows[0].id]);
    return `${rows[0].name} ya puede entrar en /admin con la contraseña nueva.`;
  }
  const { rows: found } = await db.query("select tenant_id from plataforma.tenant_slugs where slug = $1", [slug.toLowerCase()]);
  if (!found[0]) throw new Error(`No existe la empresa "${slug}".`);
  const schema = `emp_${found[0].tenant_id.replaceAll("-", "")}`;
  const { rows } = await db.query(
    `update ${schema}.users set password_hash = $1, active = true where email = $2 and not is_support returning id, name`,
    [hash, who],
  );
  if (!rows[0]) return null;
  await db.query(`delete from ${schema}.sessions where user_id = $1`, [rows[0].id]);
  return `${rows[0].name} ya puede entrar en /${slug} con la contraseña nueva.`;
}

try {
  const done = await change();
  if (done) await db.query("delete from plataforma.login_attempts", []);
  console.log(done ? `Listo: ${done}` : "No hay nadie con ese correo.");
  process.exitCode = done ? 0 : 1;
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await db.close();
}

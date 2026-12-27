/** Primer tramo de la dirección de una empresa: crm.midominio.com/<slug> */
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

/** Palabras que usa la propia plataforma o que se prestarían a engaño. */
const RESERVED = new Set([
  "admin", "administrador", "api", "app", "assets", "ayuda", "c", "configurar", "crm", "entrar", "favicon", "health",
  "login", "logout", "plataforma", "public", "publico", "registro", "salir", "salud", "soporte", "static", "www",
]);

export const isSlug = (value: string | undefined): value is string => !!value && SLUG.test(value) && !RESERVED.has(value);

/** "Café del Norte, S.A." → "cafe-del-norte-s-a" */
export const suggestSlug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");

/** Añade la empresa a una dirección interna: ("cafe", "/contactos") → "/cafe/contactos" */
export const inTenantPath = (slug: string, path: string) => `/${slug}${path === "/" ? "" : path}`;

export const TENANT_HEADER = "x-crm-empresa";
export const PATH_HEADER = "x-crm-ruta";

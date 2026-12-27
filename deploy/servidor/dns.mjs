// ¿Llega este nombre a este servidor? Si todo está bien no escribe nada. Lo usa instalar.sh:
//   node dns.mjs crm.midominio.com 203.0.113.10,10.0.0.1
import { randomBytes } from "node:crypto";
import { Resolver } from "node:dns/promises";

const [nombre, propias] = process.argv.slice(2);
const ajenas = (lista) => lista.filter((ip) => !propias.split(",").includes(ip));

function preguntarA(servidores, opciones) {
  const resolutor = new Resolver(opciones);
  resolutor.setServers(servidores);
  return async (de, tipo) => {
    try {
      return await resolutor.resolve(de, tipo);
    } catch (err) {
      if (["ENOTFOUND", "ENODATA"].includes(err.code)) return [];
      throw err;
    }
  };
}
const publico = preguntarA((process.env.DNS_PUBLICO || "1.1.1.1,8.8.8.8").split(","), { timeout: 4000, tries: 2 });

// La zona es el tramo del nombre que tiene servidores propios: de crm.midominio.com, midominio.com.
const partes = nombre.split(".");
let zona = partes.slice(-2).join(".");
let administran = [];
for (let i = 0; i < partes.length - 1 && !administran.length; i++) {
  const tramo = partes.slice(i).join(".");
  administran = await publico(tramo, "NS").catch(() => []);
  if (administran.length) zona = tramo;
}

// Un DNS público puede recordar durante horas que un registro no existía, o su valor anterior. Si su respuesta no es
// la que se espera, vale la de los servidores del propio dominio, que es a quienes pregunta Let's Encrypt.
const servidores = (await Promise.all(administran.map((ns) => publico(ns, "A").catch(() => [])))).flat();
const delDominio = servidores.length ? preguntarA(servidores, { timeout: 3000, tries: 1 }) : async () => [];
async function consultar(de, tipo) {
  const lista = await publico(de, tipo);
  if (!ajenas(lista).length && (lista.length || tipo === "AAAA")) return lista;
  const oficial = await delDominio(de, tipo).catch(() => []);
  return oficial.length ? oficial : lista;
}
/** Muchos paneles agregan el dominio solos: quien escribe «crm.midominio.com» crea «crm.midominio.com.midominio.com». */
const alguno = async (de) => (await consultar(`${de}.${zona}`, "A").catch(() => [])).length > 0;
const repetido = async () => (await alguno(nombre)) && !(await alguno(randomBytes(6).toString("hex")));

const [v4, v6] = await Promise.all([consultar(nombre, "A"), consultar(nombre, "AAAA")]);
const informe = [];
if (!v4.length) informe.push(`registro ${(await repetido()) ? "doble" : "falta"}`);
else if (ajenas(v4).length) informe.push(`registro ajeno ${ajenas(v4).join(",")}`);
if (ajenas(v6).length) informe.push(`ipv6 ${ajenas(v6).join(",")}`);
if (informe.length) {
  informe.push(`zona ${zona}`);
  if (administran.length) informe.push(`servidores ${administran.sort().join(", ")}`);
  console.log(informe.join("\n"));
}

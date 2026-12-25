"use client";
import { FileUp } from "lucide-react";
import Papa from "papaparse";
import { useRef, useState } from "react";
import { importContacts, type ImportSummary } from "@/server/actions/contacts";
import { useToast } from "./toast";
import { Button, Card, cx, LinkButton, Notice } from "./ui";

const FIELDS = [
  ["name", "Nombre", ["nombre", "name", "contacto", "cliente", "nombre completo", "full name"]],
  ["phone", "Teléfono", ["telefono", "celular", "movil", "whatsapp", "phone", "numero", "tel", "mobile"]],
  ["email", "Correo", ["correo", "email", "e-mail", "mail", "correo electronico"]],
  ["company", "Empresa", ["empresa", "company", "compania", "organizacion", "negocio"]],
  ["position", "Cargo", ["cargo", "puesto", "position", "job title"]],
  ["city", "Ciudad", ["ciudad", "city", "localidad"]],
  ["source", "Origen", ["origen", "source", "fuente", "canal"]],
  ["tags", "Etiquetas", ["etiquetas", "tags", "etiqueta", "grupo"]],
  ["notes", "Notas", ["notas", "notes", "comentarios", "observaciones"]],
] as const;
type Key = (typeof FIELDS)[number][0];

const MAX_ROWS = 20_000;
const BATCH = 100;
const clean = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

type Parsed = { name: string; headers: string[]; rows: string[][] };

export function ImportContacts() {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Parsed | null>(null);
  const [map, setMap] = useState<Partial<Record<Key, number>>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [dragging, setDragging] = useState(false);

  const load = async (picked: File | undefined) => {
    if (!picked) return;
    if (/\.xlsx?$/i.test(picked.name)) {
      return toast("Ese es un archivo de Excel. Guárdalo como CSV y vuelve a subirlo.", "error");
    }
    // Excel en español suele guardar en Windows-1252; si no es UTF-8 válido se usa esa codificación.
    const bytes = await picked.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("windows-1252").decode(bytes);
    }
    const { data } = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    const [headers, ...rows] = data;
    if (!headers || !rows.length) return toast("El archivo está vacío o no tiene una fila de títulos.", "error");
    if (rows.length > MAX_ROWS) return toast(`El archivo tiene ${rows.length} filas. Divídelo en partes de ${MAX_ROWS}.`, "error");
    const guess: Partial<Record<Key, number>> = {};
    for (const [key, , names] of FIELDS) {
      const i = headers.findIndex((h) => (names as readonly string[]).includes(clean(h)));
      if (i >= 0) guess[key] = i;
    }
    setMap(guess);
    setResult(null);
    setFile({ name: picked.name, headers, rows });
  };

  const run = async () => {
    if (!file) return;
    const total: ImportSummary = { created: 0, updated: 0, skipped: [] };
    setProgress(0);
    const rows = file.rows.map((r) =>
      Object.fromEntries(Object.entries(map).map(([key, i]) => [key, (r[i as number] ?? "").slice(0, key === "notes" ? 5000 : 300)])),
    );
    for (let offset = 0; offset < rows.length; offset += BATCH) {
      const res = await importContacts({ offset, rows: rows.slice(offset, offset + BATCH) }).catch(() => null);
      if (!res?.ok) {
        toast(res ? res.error : "Se cortó la conexión.", "error");
        total.skipped.push({ row: offset + 1, reason: `La importación se detuvo aquí. Vuelve a subir el archivo: no se duplicará lo ya importado.` });
        break;
      }
      const data = res.data as ImportSummary;
      total.created += data.created;
      total.updated += data.updated;
      total.skipped.push(...data.skipped);
      setProgress(Math.min(1, (offset + BATCH) / rows.length));
    }
    setProgress(null);
    setResult(total);
    setFile(null);
  };

  if (result) {
    return (
      <Card title="Resultado">
        <p className="text-base">
          <strong className="num">{result.created}</strong> {result.created === 1 ? "contacto nuevo" : "contactos nuevos"} y{" "}
          <strong className="num">{result.updated}</strong> {result.updated === 1 ? "actualizado" : "actualizados"}.
        </p>
        {result.skipped.length > 0 && (
          <div className="mt-4">
            <p className="font-semibold">{result.skipped.length === 1 ? "1 fila" : `${result.skipped.length} filas`} sin importar</p>
            <ul className="scroll-thin mt-2 max-h-64 space-y-1 overflow-y-auto text-soft">
              {result.skipped.slice(0, 500).map((s) => (
                <li key={`${s.row}-${s.reason}`}>
                  <span className="num">Fila {s.row + 1}</span>: {s.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <LinkButton href="/contactos" variant="primary">
            Ver contactos
          </LinkButton>
          <Button onClick={() => setResult(null)}>Importar otro archivo</Button>
        </div>
      </Card>
    );
  }

  if (!file) {
    return (
      <Card>
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void load(e.dataTransfer.files[0]);
          }}
          className={cx(
            "flex w-full flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-6 py-14 text-center hover:bg-sunken",
            dragging && "border-brand bg-brand-soft",
          )}
        >
          <FileUp size={26} aria-hidden className="text-muted" />
          <span className="font-semibold">Elige un archivo CSV o arrástralo aquí</span>
          <span className="max-w-[52ch] text-muted">
            La primera fila debe tener los títulos: Nombre, Teléfono, Correo, Empresa, Etiquetas… En el siguiente paso confirmas qué es cada
            columna.
          </span>
        </button>
        <input ref={input} type="file" accept=".csv,text/csv,.txt,.xlsx" aria-label="Archivo CSV" className="sr-only" tabIndex={-1} onChange={(e) => void load(e.target.files?.[0])} />
      </Card>
    );
  }

  const ready = map.name !== undefined || map.phone !== undefined || map.email !== undefined;
  const shown = FIELDS.filter(([key]) => map[key] !== undefined);
  return (
    <div className="grid gap-4">
      <Card title={`${file.name}: ${file.rows.length} filas`}>
        <p className="mb-3 text-muted">Confirma qué columna de tu archivo corresponde a cada dato.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map(([key, label]) => (
            <label key={key} className="block">
              <span className="mb-1 block font-medium">{label}</span>
              <select
                className="control"
                value={map[key] ?? ""}
                onChange={(e) => setMap((m) => ({ ...m, [key]: e.target.value === "" ? undefined : Number(e.target.value) }))}
              >
                <option value="">No importar</option>
                {file.headers.map((h, i) => (
                  <option key={i} value={i}>
                    {h || `Columna ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </Card>
      {ready && (
        <Card title="Así se verán las primeras filas" flush>
          <div className="scroll-thin overflow-x-auto">
            <table className="table-list">
              <thead>
                <tr>
                  {shown.map(([key, label]) => (
                    <th key={key}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {file.rows.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    {shown.map(([key]) => (
                      <td key={key} className="max-w-60 truncate">
                        {r[map[key]!]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Notice tone={ready ? "info" : "warn"}>
        {ready
          ? "Si un teléfono o correo ya existe, no se duplica: solo se completan los datos que le falten a esa ficha."
          : "Indica al menos la columna del nombre, el teléfono o el correo."}
      </Notice>
      <div className="flex items-center justify-end gap-3">
        {progress !== null && (
          <span className="num text-muted" role="status">
            {Math.round(progress * 100)} %
          </span>
        )}
        <Button onClick={() => setFile(null)} disabled={progress !== null}>
          Elegir otro archivo
        </Button>
        <Button variant="primary" disabled={!ready || progress !== null} onClick={() => void run()}>
          {progress !== null ? "Importando…" : `Importar ${file.rows.length} contactos`}
        </Button>
      </div>
    </div>
  );
}

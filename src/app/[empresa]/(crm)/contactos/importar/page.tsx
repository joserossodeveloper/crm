import type { Metadata } from "next";
import { ImportContacts } from "@/components/import-contacts";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Importar contactos" };

export default async function ImportPage() {
  await requireUser();
  return (
    <>
      <PageHeader
        back={{ href: "/contactos", label: "Contactos" }}
        title="Importar contactos"
        description="Sube un archivo CSV. Desde Excel o Google Sheets: Archivo > Descargar o Guardar como > CSV."
      />
      <ImportContacts />
    </>
  );
}

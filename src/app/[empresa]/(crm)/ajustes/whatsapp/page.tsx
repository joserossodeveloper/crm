import { desc, isNotNull, or } from "drizzle-orm";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ActionForm, ConfirmButton, FormActions, Input } from "@/components/form";
import { CopyField, ReprocessButton } from "@/components/settings/whatsapp";
import { Badge, Card, DataList, EmptyState, Notice, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { webhookEvents, type Settings } from "@/db/schema";
import { formatDateTime, timeAgo } from "@/lib/format";
import { connectWhatsApp, disconnectWhatsApp, registerNumber } from "@/server/actions/settings";
import { requireAdmin } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { requestTenant, scoped } from "@/server/tenants";
import { appUrl } from "@/server/url";
import { ensureVerifyToken, type FullConfig, isConnected, readConfig } from "@/server/whatsapp/config";

export const metadata: Metadata = { title: "WhatsApp" };

const recentEvents = scoped(async () =>
  db
    .select({
      id: webhookEvents.id,
      summary: webhookEvents.summary,
      error: webhookEvents.error,
      processedAt: webhookEvents.processedAt,
      receivedAt: webhookEvents.receivedAt,
    })
    .from(webhookEvents)
    .where(or(isNotNull(webhookEvents.summary), isNotNull(webhookEvents.error)))
    .orderBy(desc(webhookEvents.receivedAt))
    .limit(10),
);

export default async function WhatsAppPage() {
  await requireAdmin();
  const [settings, verifyToken, base, tenant, events] = await Promise.all([
    getSettings(),
    ensureVerifyToken(),
    appUrl(),
    requestTenant(),
    recentEvents(),
  ]);
  const config = readConfig(settings);
  const connected = isConnected(config);
  // Con el identificador y no con el nombre: si la empresa cambia de dirección, Meta sigue llegando.
  const webhook = <Webhook url={`${base}/api/whatsapp/webhook/${tenant!.id}`} token={verifyToken} />;

  return (
    <>
      <PageHeader title="WhatsApp" description="Conecta tu número con la API oficial de WhatsApp Business (Cloud API de Meta)." />
      {connected ? (
        <div className="space-y-4">
          <Card
            title={
              <span className="flex items-center gap-2">
                Conexión <Badge tone="brand">Conectado</Badge>
              </span>
            }
            action={
              <ConfirmButton
                label="Desconectar"
                size="sm"
                title="Desconectar WhatsApp"
                description="Dejarás de recibir y enviar mensajes desde el CRM. Las conversaciones guardadas no se borran."
                confirm="Desconectar"
                action={disconnectWhatsApp.bind(null, {})}
              />
            }
          >
            <DataList
              items={[
                ["Número", settings.waDisplayPhone],
                ["Nombre", settings.waVerifiedName],
                ["Conectado", settings.waConnectedAt && formatDateTime(settings.waConnectedAt, settings.timezone)],
                ["Último aviso", events[0] ? timeAgo(events[0].receivedAt) : "Meta todavía no ha enviado ninguno"],
                ["Versión de la API", config.apiVersion],
              ]}
            />
            {!events.length && (
              <div className="mt-4">
                <Notice tone="warn">
                  Falta comprobar la recepción. Configura el webhook con los datos de abajo y escribe al número desde otro teléfono.
                </Notice>
              </div>
            )}
            {!config.appSecret && (
              <div className="mt-4">
                <Notice tone="danger">Falta la clave secreta de la app. Sin ella el CRM rechaza los mensajes entrantes.</Notice>
              </div>
            )}
          </Card>
          <Card title="Webhook">{webhook}</Card>
          <Card title="Registrar el número">
            <p className="mb-3 max-w-[65ch] text-muted">
              Hazlo una sola vez si agregaste tu propio número y Meta responde que no está registrado. Elige un PIN de 6 números y guárdalo: será la
              verificación en dos pasos de ese número. Si ya tenía un PIN, escribe ese mismo.
            </p>
            <ActionForm action={registerNumber} className="flex flex-wrap items-end gap-3" resetOnDone>
              <Input label="PIN" name="pin" inputMode="numeric" maxLength={6} autoComplete="off" className="w-40" />
              <FormActions>Registrar</FormActions>
            </ActionForm>
          </Card>
          <Card title="Credenciales">
            <CredentialsForm settings={settings} config={config} />
          </Card>
        </div>
      ) : (
        <>
          <Notice tone="warn">
            <strong className="font-semibold">Modo de prueba.</strong> Puedes usar la bandeja con mensajes simulados mientras preparas la cuenta de Meta.
          </Notice>
          <ol className="card mt-4 divide-y divide-line">
            <Step n={1} title="Crea una app en Meta">
              <p>
                Entra a <Meta href="https://developers.facebook.com/apps">developers.facebook.com/apps</Meta> y crea una app. Elige el caso de uso para
                conectar con clientes por WhatsApp y selecciona el portafolio comercial de tu empresa.
              </p>
            </Step>
            <Step n={2} title="Ubica los identificadores">
              <p>
                En la app abre <Path>WhatsApp › Configuración de la API</Path>. Ahí están el <strong>identificador del número de teléfono</strong> y el{" "}
                <strong>identificador de la cuenta de WhatsApp Business</strong>.
              </p>
              <p>
                Meta te da un número de prueba gratis. Para usar el tuyo, agrégalo en esa misma pantalla. No puede estar en uso en la app normal de
                WhatsApp.
              </p>
            </Step>
            <Step n={3} title="Genera un token permanente">
              <p>
                El token que aparece en esa pantalla vence en pocas horas. Para uno permanente entra a{" "}
                <Meta href="https://business.facebook.com/settings/system-users">Configuración del negocio › Usuarios del sistema</Meta>:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>Agrega un usuario del sistema con rol de administrador.</li>
                <li>Asígnale la app y la cuenta de WhatsApp, con control total.</li>
                <li>
                  Genera un token sin vencimiento con los permisos <Code>whatsapp_business_messaging</Code> y{" "}
                  <Code>whatsapp_business_management</Code>.
                </li>
              </ul>
            </Step>
            <Step n={4} title="Pega los datos aquí">
              <p>
                La clave secreta está en <Path>Configuración de la app › Básica</Path>. El token y la clave se guardan cifrados.
              </p>
              <CredentialsForm settings={settings} config={config} />
            </Step>
            <Step n={5} title="Configura el webhook">{webhook}</Step>
            <Step n={6} title="Pasa a producción">
              <p>
                Publica la app en Meta para recibir mensajes de cualquier cliente. En el administrador de WhatsApp agrega un método de pago: Meta cobra por
                algunas plantillas según el país.
              </p>
            </Step>
          </ol>
          <p className="mt-3 text-[13px] text-muted">Meta cambia los nombres de sus menús con frecuencia; pueden variar un poco.</p>
        </>
      )}

      <Card title="Avisos recibidos de Meta" flush className="mt-4">
        {events.length ? (
          <ul className="divide-y divide-line">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                <span className="num w-28 shrink-0 text-[13px] text-muted">{formatDateTime(e.receivedAt, settings.timezone)}</span>
                <span className="min-w-0 flex-1 basis-52 break-words">
                  <span className="block first-letter:uppercase">{e.summary}</span>
                  {e.error && <span className="block text-[13px] font-medium text-danger">{e.error}</span>}
                </span>
                {e.error && <ReprocessButton id={e.id} />}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Ninguno todavía">Cada mensaje o estado de entrega que envíe Meta quedará registrado aquí durante 14 días.</EmptyState>
        )}
      </Card>
    </>
  );
}

function Webhook({ url, token }: { url: string; token: string }) {
  const usable = url.startsWith("https://");
  return (
    <div className="space-y-3">
      <p>
        En la app de Meta abre <Path>WhatsApp › Configuración</Path>, pega estos dos valores y presiona <strong>Verificar y guardar</strong>.
      </p>
      <CopyField label="URL de devolución de llamada" value={url} />
      <CopyField label="Token de verificación" value={token} />
      <p>
        Después, en la lista de campos, suscríbete a <Code>messages</Code> (obligatorio) y a <Code>message_template_status_update</Code> para saber cuándo
        aprueban tus plantillas.
      </p>
      {!usable && (
        <Notice tone="warn">Meta solo acepta direcciones públicas con https. Publica el CRM en internet antes de este paso; la guía está en el README.</Notice>
      )}
    </div>
  );
}

function CredentialsForm({ settings, config }: { settings: Settings; config: FullConfig }) {
  return (
    <ActionForm action={connectWhatsApp} className="space-y-4">
      <Input label="Identificador del número de teléfono" name="phoneNumberId" inputMode="numeric" autoComplete="off" required defaultValue={settings.waPhoneNumberId ?? ""} hint="No es tu teléfono: es un número largo que asigna Meta." />
      <Input label="Identificador de la cuenta de WhatsApp Business" name="wabaId" inputMode="numeric" autoComplete="off" required defaultValue={settings.waWabaId ?? ""} />
      <Input label="Token de acceso" name="accessToken" type="password" autoComplete="off" required={!config.accessToken} hint={config.accessToken ? "Ya hay uno guardado. Déjalo vacío para conservarlo." : undefined} />
      <Input label="Clave secreta de la app" name="appSecret" type="password" autoComplete="off" required={!config.appSecret} hint={config.appSecret ? "Ya hay una guardada. Déjala vacía para conservarla." : undefined} />
      <FormActions>{isConnected(config) ? "Guardar y comprobar" : "Conectar"}</FormActions>
    </ActionForm>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 p-4 sm:p-5">
      <span className="num flex size-7 shrink-0 items-center justify-center rounded-full bg-rail text-[13px] font-bold text-white">{n}</span>
      <div className="min-w-0 flex-1 space-y-3">
        <h2 className="pt-0.5 text-base font-semibold">{title}</h2>
        <div className="space-y-3 text-soft">{children}</div>
      </div>
    </li>
  );
}
const Meta = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="font-medium text-brand underline underline-offset-2">
    {children}
  </a>
);
const Path = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-ink">{children}</strong>;
const Code = ({ children }: { children: ReactNode }) => <code className="rounded bg-sunken px-1 py-0.5 font-mono text-[13px] wrap-anywhere">{children}</code>;

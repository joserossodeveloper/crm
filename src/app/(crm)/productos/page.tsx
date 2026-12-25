import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { FilterSearch } from "@/components/filters";
import { ConfirmButton, DialogButton } from "@/components/form";
import { ProductForm } from "@/components/forms-crm";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { money } from "@/lib/format";
import type { SearchParams } from "@/lib/params";
import { deleteProduct } from "@/server/actions/sales";
import { requireUser } from "@/server/auth";
import { listProducts } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Productos" };

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const { q } = await searchParams;
  const [products, settings] = await Promise.all([listProducts(q), getSettings()]);
  const create = (
    <DialogButton variant="primary" title="Nuevo producto o servicio" label={<><Plus size={16} aria-hidden /> Nuevo producto</>}>
      <ProductForm />
    </DialogButton>
  );
  return (
    <>
      <PageHeader title="Productos" description="Tu catálogo de productos y servicios para armar cotizaciones más rápido.">
        {create}
      </PageHeader>
      <div className="mb-3 flex max-w-md">
        <FilterSearch placeholder="Nombre o código" />
      </div>
      <Card flush>
        {products.length === 0 ? (
          <EmptyState title={q ? "Ningún producto coincide" : "Tu catálogo está vacío"} action={q ? <LinkButton href="/productos">Quitar búsqueda</LinkButton> : create} />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-list">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th className="hidden sm:table-cell">Código</th>
                  <th className="text-right">Precio</th>
                  <th>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="font-semibold">{p.name}</span> {!p.active && <Badge>No disponible</Badge>}
                      {p.description && <div className="line-clamp-2 max-w-[60ch] text-[13px] text-muted">{p.description}</div>}
                    </td>
                    <td className="hidden text-muted sm:table-cell">{p.sku}</td>
                    <td className="num text-right whitespace-nowrap">
                      {money(p.price, settings)}
                      {p.unit && <span className="text-muted"> / {p.unit}</span>}
                    </td>
                    <td className="w-px">
                      <div className="flex justify-end">
                        <DialogButton iconOnly={`Editar ${p.name}`} label={<Pencil size={16} />} title="Editar producto">
                          <ProductForm product={p} />
                        </DialogButton>
                        {user.role === "admin" && (
                          <ConfirmButton
                            iconOnly={`Eliminar ${p.name}`}
                            label={<Trash2 size={16} />}
                            title="Eliminar producto"
                            description={<>Se quitará <strong>{p.name}</strong> del catálogo. Las cotizaciones ya hechas no cambian.</>}
                            confirm="Eliminar producto"
                            action={deleteProduct.bind(null, { id: p.id })}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

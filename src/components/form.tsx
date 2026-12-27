"use client";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import type { ActionResult } from "@/server/action";
import { useTenantPath } from "./link";
import { useToast } from "./toast";
import { Button, cx, IconButton } from "./ui";

type FormState = { errors: Record<string, string>; pending: boolean };
const FormContext = createContext<FormState>({ errors: {}, pending: false });
const DialogContext = createContext<{ close: () => void } | null>(null);
export const useDialog = () => useContext(DialogContext);

type ServerAction = (input: FormData) => Promise<ActionResult>;

/** Ejecuta una acción de servidor mostrando avisos y siguiendo la redirección que indique. */
export function useAction() {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const to = useTenantPath();
  const run = useCallback(
    <T,>(call: () => Promise<ActionResult<T>>, onResult?: (result: ActionResult<T>) => void, showError = true) =>
      start(async () => {
        let result: ActionResult<T>;
        try {
          result = await call();
        } catch {
          result = { ok: false, error: "No hay conexión con el servidor. Inténtalo de nuevo." };
        }
        if (!result.ok) {
          if (showError) toast(result.error, "error");
        } else if (result.message) toast(result.message);
        onResult?.(result);
        if (result.ok && result.redirectTo) router.push(to(result.redirectTo));
      }),
    [toast, router, to],
  );
  return { run, pending };
}

/** Formulario que conserva lo escrito si hay un error y marca los campos con problema. */
export function ActionForm({
  action,
  children,
  onDone,
  className,
  resetOnDone,
}: {
  action: unknown;
  children: ReactNode;
  onDone?: (data: unknown) => void;
  className?: string;
  resetOnDone?: boolean;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const { run, pending } = useAction();
  const dialog = useDialog();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      noValidate
      className={className ?? "space-y-4"}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter);
        run(
          () => (action as ServerAction)(data),
          (result) => {
            if (!result.ok) {
              const fields = { ...result.fields };
              const find = (name: string) => ref.current?.querySelector<HTMLElement>(`[name="${name}"]:not([type=hidden])`);
              const first = Object.keys(fields).find(find);
              // La explicación se lee junto al campo; si no hay un campo culpable, al final del formulario.
              if (first) fields[first] = result.error;
              setErrors(fields);
              setProblem(first ? null : result.error);
              if (first) find(first)?.focus();
              return;
            }
            setErrors({});
            setProblem(null);
            if (resetOnDone) ref.current?.reset();
            onDone?.(result.data);
            dialog?.close();
          },
          false,
        );
      }}
    >
      <FormContext.Provider value={{ errors, pending }}>{children}</FormContext.Provider>
      {problem && <FormProblem>{problem}</FormProblem>}
    </form>
  );
}

function FormProblem({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // Sin devolver el resultado: en navegadores recientes es una promesa y React la tomaría por una limpieza.
    void ref.current?.scrollIntoView({ block: "nearest" });
  }, [children]);
  return (
    <p ref={ref} role="alert" className="col-span-full w-full rounded-md bg-danger-soft px-3 py-2 font-medium text-danger">
      {children}
    </p>
  );
}

export function SubmitButton({ children, ...props }: ComponentProps<typeof Button>) {
  const { pending } = useContext(FormContext);
  return (
    <Button type="submit" variant="primary" disabled={pending} {...props}>
      {pending ? "Guardando…" : children}
    </Button>
  );
}

export function FormActions({ children = "Guardar" }: { children?: ReactNode }) {
  const dialog = useDialog();
  return (
    <div className="flex justify-end gap-2 pt-1">
      {dialog && <Button onClick={dialog.close}>Cancelar</Button>}
      <SubmitButton>{children}</SubmitButton>
    </div>
  );
}

type FieldProps = { label: string; hint?: ReactNode; className?: string };

function useField(name: string | undefined, hint: ReactNode) {
  const id = useId();
  const error = useContext(FormContext).errors[name ?? ""];
  const describedBy = error || hint ? `${id}-ayuda` : undefined;
  return { id, error, props: { id, name, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy } as const };
}

function Wrapper({ id, label, hint, error, required, className, children }: FieldProps & { id: string; error?: string; required?: boolean; children: ReactNode }) {
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
        {required && <span className="text-muted"> *</span>}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${id}-ayuda`} className={cx("mt-1 text-[13px]", error ? "font-medium text-danger" : "text-muted")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Input({ label, hint, className, ...props }: ComponentProps<"input"> & FieldProps) {
  const field = useField(props.name, hint);
  return (
    <Wrapper {...{ label, hint, className }} id={field.id} error={field.error} required={props.required}>
      <input {...props} {...field.props} className="control" />
    </Wrapper>
  );
}

export function Textarea({ label, hint, className, ...props }: ComponentProps<"textarea"> & FieldProps) {
  const field = useField(props.name, hint);
  return (
    <Wrapper {...{ label, hint, className }} id={field.id} error={field.error} required={props.required}>
      <textarea rows={3} {...props} {...field.props} className="control resize-y" />
    </Wrapper>
  );
}

export function Select({ label, hint, className, children, ...props }: ComponentProps<"select"> & FieldProps) {
  const field = useField(props.name, hint);
  return (
    <Wrapper {...{ label, hint, className }} id={field.id} error={field.error} required={props.required}>
      <select {...props} {...field.props} className="control">
        {children}
      </select>
    </Wrapper>
  );
}

export function Checkbox({ label, hint, className, ...props }: ComponentProps<"input"> & FieldProps) {
  const id = useId();
  return (
    <div className={cx("flex items-start gap-2.5", className)}>
      <input id={id} type="checkbox" {...props} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
      <label htmlFor={id} className="font-medium">
        {label}
        {hint && <span className="block font-normal text-muted">{hint}</span>}
      </label>
    </div>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onMouseDown={(e) => e.target === ref.current && ref.current?.close()}
      className={cx("w-[calc(100vw-24px)] rounded-card bg-surface p-0 text-ink shadow-pop", wide ? "max-w-3xl" : "max-w-lg")}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-48px)] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line py-2.5 pr-2.5 pl-5">
            <h2 id={titleId} className="text-base font-bold">
              {title}
            </h2>
            <IconButton label="Cerrar" onClick={() => ref.current?.close()}>
              <X size={18} />
            </IconButton>
          </div>
          <div className="scroll-thin overflow-y-auto px-5 py-4">
            <DialogContext.Provider value={{ close: () => ref.current?.close() }}>{children}</DialogContext.Provider>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** Botón que abre una ventana con el contenido indicado. */
export function DialogButton({
  title,
  label,
  children,
  wide,
  iconOnly,
  ...button
}: Omit<ComponentProps<typeof Button>, "children" | "title"> & {
  title: string;
  label: ReactNode;
  children: ReactNode;
  wide?: boolean;
  iconOnly?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {iconOnly ? (
        <IconButton label={iconOnly} onClick={() => setOpen(true)}>
          {label}
        </IconButton>
      ) : (
        <Button {...button} onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={title} wide={wide}>
        {children}
      </Dialog>
    </>
  );
}

/** Pide confirmación antes de una acción que no se puede deshacer. */
export function ConfirmButton({
  title,
  description,
  confirm,
  action,
  label,
  iconOnly,
  onDone,
  ...button
}: Omit<ComponentProps<typeof Button>, "action" | "title"> & {
  title: string;
  description: ReactNode;
  confirm: string;
  action: () => Promise<ActionResult>;
  label: ReactNode;
  iconOnly?: string;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  return (
    <>
      {iconOnly ? (
        <IconButton label={iconOnly} onClick={() => setOpen(true)} className="hover:bg-danger-soft hover:text-danger">
          {label}
        </IconButton>
      ) : (
        <Button {...button} onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <div className="text-soft">{description}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => setOpen(false)}>Cancelar</Button>
          <Button
            variant="danger"
            disabled={pending}
            onClick={() =>
              run(action, (r) => {
                if (!r.ok) return;
                setOpen(false);
                onDone?.();
              })
            }
          >
            {confirm}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

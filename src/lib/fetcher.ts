export async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (res.status === 401) {
    // La dirección empieza por la empresa: /<empresa>/api/...
    window.location.assign(`/${url.split("/")[1]}/entrar`);
    throw new Error("Sesión terminada");
  }
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json() as Promise<T>;
}

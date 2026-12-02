const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

function config(token?: string) {
  if (!url || !key) throw new Error("Supabase environment variables are missing.");
  return { url, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, "Content-Type": "application/json" } };
}

export async function supabaseRequest<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const client = config(token);
  const headers = new Headers(client.headers);
  new Headers(init.headers).forEach((value, name) => headers.set(name, value));
  const response = await fetch(`${client.url}${path}`, { ...init, headers, cache: "no-store" });
  if (!response.ok) throw new Error(`Supabase request failed (${response.status})`);
  return response.json() as Promise<T>;
}

export async function signInWithPassword(email: string, password: string) {
  return supabaseRequest<{ access_token: string }>("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) });
}

export async function signUpWithPassword(fullName: string, email: string, password: string) {
  return supabaseRequest<{ user: { id: string }; access_token?: string }>("/auth/v1/signup", { method: "POST", body: JSON.stringify({ email, password, data: { full_name: fullName } }) });
}

// AI calls go through our edge function; the API key lives on the server.
export async function summarize(text: string) {
  const res = await fetch('/functions/v1/summarize', { method: 'POST', body: text });
  return res.json();
}

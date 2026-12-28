let cached;
export function bootstrapContent(name) {
  if (!cached) {
    try { cached = JSON.parse(document.getElementById('storefront-bootstrap')?.textContent || '{}'); } catch { cached = {}; }
  }
  return cached?.[name];
}

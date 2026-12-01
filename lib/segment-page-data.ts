import "server-only";
import { query } from "./db";
import { countryName } from "./phone";

export async function segmentEditorData() {
  const [tags, countries, cities, imports] = await Promise.all([
    query<{ id: number; name: string }>("SELECT id, name FROM tags ORDER BY name"),
    query<{ country: string }>("SELECT DISTINCT country FROM customers WHERE country IS NOT NULL ORDER BY country"),
    query<{ city: string }>("SELECT DISTINCT city FROM customers WHERE city IS NOT NULL AND city <> '' ORDER BY city LIMIT 500"),
    query<{ id: number; file_name: string }>("SELECT id, file_name FROM imports WHERE status = 'completed' ORDER BY id DESC LIMIT 100"),
  ]);
  return {
    tags: tags.map((t) => ({ id: Number(t.id), name: t.name })),
    countries: countries.map((c) => ({ code: c.country, name: countryName(c.country) })),
    cities: cities.map((c) => c.city),
    imports: imports.map((i) => ({ id: Number(i.id), file_name: i.file_name })),
  };
}

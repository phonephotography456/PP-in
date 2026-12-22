// Seeds states, cities (districts) and areas (post offices) from the India Post pincode directory CSV
// (data.gov.in "All India Pincode Directory", Government Open Data Licence). Migration 0071 first.
//   node scripts/seed-areas.mjs <pincode.csv> [--state karnataka] [--apply]
// Dry run by default: prints what would be created. With --apply it inserts only what is missing and never changes an
// existing state, city or area. New states and cities are created INACTIVE: an admin enables them in Admin > Locations,
// and the areas of a city are available as soon as the city is. Branch offices (villages) are skipped.
import fs from "node:fs";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const [file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const apply = process.argv.includes("--apply");
const onlyState = process.argv.includes("--state") ? process.argv[process.argv.indexOf("--state") + 1] : null;
if (!file) { console.error("Usage: node scripts/seed-areas.mjs <pincode.csv> [--state <slug>] [--apply]"); process.exit(1); }

const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
const title = (s) => s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bAnd\b/g, "and").replace(/\bOf\b/g, "of").replace(/^The /, "");
// India Post district -> the city people use, first one that already exists wins (Bangalore is "bangalore" on the live
// site, "bengaluru" elsewhere). A district with no match becomes its own inactive city, which the dry run lists for review.
const CITY_ALIAS = {
  "bengaluru-urban": ["bangalore", "bengaluru"], dharwad: ["hubballi"], "dakshina-kannada": ["mangaluru"], ernakulam: ["kochi"],
  "mumbai-suburban": ["mumbai"], "gautam-buddha-nagar": ["noida"], khordha: ["bhubaneswar"], "kamrup-metropolitan": ["guwahati"],
  ahmadabad: ["ahmedabad"], visakhapatanam: ["visakhapatnam"], krishna: ["vijayawada"], "thiruvananthapuram": ["thiruvananthapuram"],
};
// Office name -> locality: "Indiranagar S.O (Bengaluru)" -> "Indiranagar". Head/general offices and special counters are skipped.
const SKIP = /G\.?P\.?O|Foreign Post|Legislators|Parliament|Secretariat|Training|Campus|\bAirport\b|Workshop|Depot|Hospital|Air Force|\bStation\b|College|Institute|Command|Cantt|Regiment|\bBn\b|^\d/i;
const locality = (office) => office.replace(/\s+(H\.?O|S\.?O|B\.?O|P\.?O|G\.P\.O\.?)\b.*$/i, "").replace(/\s+/g, " ").trim();

const csv = fs.readFileSync(file, "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const rows = [];
for (const line of csv) {
  const f = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  const [, , , office, pin, type, , district, state] = f;
  if (!office || type === "BO" || SKIP.test(office) || !/^\d{6}$/.test(pin)) continue;
  const name = locality(office);
  if (name.length < 3) continue;
  rows.push({ state: title(state), district: title(district), name, pin });
}

const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
try {
  const dbStates = new Map((await sql`select id, slug from public.states`).map((s) => [s.slug, s.id]));
  const dbCities = new Map((await sql`select id, state_id, slug from public.cities`).map((c) => [`${c.state_id}/${c.slug}`, c.id]));
  const plan = { states: 0, cities: 0, areas: 0 };
  const created = { cities: new Set() };
  const areaRows = [];
  const seen = new Set();

  for (const r of rows) {
    const stateSlug = slugify(r.state);
    if (onlyState && stateSlug !== onlyState) continue;
    if (!dbStates.has(stateSlug)) {
      plan.states++;
      if (apply) { const [s] = await sql`insert into public.states (name, slug, is_active) values (${r.state}, ${stateSlug}, false) returning id`; dbStates.set(stateSlug, s.id); }
      else dbStates.set(stateSlug, `new:${stateSlug}`);
    }
    const stateId = dbStates.get(stateSlug);
    const dSlug = slugify(r.district);
    const citySlug = (CITY_ALIAS[dSlug] ?? []).find((c) => dbCities.has(`${stateId}/${c}`)) ?? dSlug;
    let cityId = dbCities.get(`${stateId}/${citySlug}`);
    if (!cityId) {
      plan.cities++; created.cities.add(`${r.state} / ${r.district}`);
      if (apply) { const [c] = await sql`insert into public.cities (state_id, name, slug, is_active) values (${stateId}, ${r.district}, ${citySlug}, false) returning id`; cityId = c.id; }
      else cityId = `new:${stateId}/${citySlug}`;
      dbCities.set(`${stateId}/${citySlug}`, cityId);
    }
    const aSlug = slugify(r.name);
    const key = `${cityId}/${aSlug}`;
    if (!aSlug || seen.has(key)) continue;
    seen.add(key);
    areaRows.push({ city_id: cityId, name: r.name.slice(0, 120), slug: aSlug.slice(0, 120), pincode: r.pin });
  }

  if (apply) {
    for (let i = 0; i < areaRows.length; i += 1000) {
      const res = await sql`insert into public.areas ${sql(areaRows.slice(i, i + 1000), "city_id", "name", "slug", "pincode")} on conflict (city_id, slug) do nothing returning 1`;
      plan.areas += res.length;
    }
  } else plan.areas = areaRows.length;
  console.log(apply ? "APPLIED" : "DRY RUN (nothing written)", plan);
  if (!apply) console.log("new cities (first 15):", [...created.cities].slice(0, 15));
} finally { await sql.end(); }

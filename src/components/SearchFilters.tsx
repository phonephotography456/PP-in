"use client";
import Form from "next/form";
import { useState, type ChangeEvent } from "react";
import { LEVELS, PRICE_RANGES } from "@/lib/format";
import type { FilterOptions } from "@/lib/public";

export type Values = Partial<Record<"service" | "state" | "city" | "phone" | "price" | "level", string>>;
export type Budget = { label: string; min?: number; max?: number };

// Order: Service → State → City → Smartphone brand/model → Price. City options depend on state.
// `phone` is a model id, or "b:<brand-slug>" for any model of a brand.
// `budget`: a landing page's own price range, offered as price "lp" (see PAGE_BUDGET in Listing.tsx).
// Every dropdown lists only options that return results together with the other selections (options.offers).
export function SearchFilters({ action, options, values = {}, vertical = false, fixedService, budget }: { action: string; options: FilterOptions; values?: Values; vertical?: boolean; fixedService?: string; budget?: Budget | null }) {
  const [sel, setSel] = useState({ service: values.service ?? "", state: values.state ?? "", city: values.city ?? "", phone: values.phone ?? "", price: values.price ?? "", level: values.level ?? "" });
  type Key = keyof typeof sel;
  type Offer = FilterOptions["offers"][number];
  const gi = vertical ? "" : " glass-input"; // glossy controls in the horizontal (hero) variant

  const brandModels = new Map(options.brands.map((b) => [b.slug, new Set(b.models.map((m) => m.id))]));
  const matches: Record<Key, (o: Offer, v: string) => boolean> = {
    service: (o, v) => o.service === v,
    state: (o, v) => o.state === v,
    city: (o, v) => o.city === v,
    level: (o, v) => o.level === v,
    phone: (o, v) => !!o.model && (v.startsWith("b:") ? !!brandModels.get(v.slice(2))?.has(o.model) : o.model === v),
    price: (o, v) => {
      if (v === "lp") return (budget?.min === undefined || o.price >= budget.min) && (budget?.max === undefined || o.price <= budget.max);
      const r = PRICE_RANGES.find((x) => x.id === v);
      return !r || (o.price >= r.min && o.price < r.max);
    },
  };
  const current = { ...sel, service: fixedService ?? sel.service };
  /** Offers left after applying every selection except the skipped ones. */
  const pool = (skip: Key[]) => options.offers.filter((o) => (Object.keys(matches) as Key[]).every((k) => skip.includes(k) || !current[k] || matches[k](o, current[k])));
  /** Options of one dropdown that have results (the current selection always stays listed). */
  const available = <T,>(key: Key, list: readonly T[], valueOf: (t: T) => string, skip: Key[] = [key]) => {
    const rows = pool(skip);
    return list.filter((t) => valueOf(t) === sel[key] || rows.some((o) => matches[key](o, valueOf(t))));
  };

  const serviceOpts = available("service", options.services, (s) => s.slug);
  // Changing the state clears the city, so the city never narrows the state list.
  const stateOpts = available("state", options.states, (s) => s.slug, ["state", "city"]);
  const cityOpts = available("city", options.cities.filter((c) => c.stateSlug === sel.state), (c) => c.slug);
  const brandOpts = options.brands
    .map((b) => ({ ...b, any: available("phone", [`b:${b.slug}`], (v) => v).length > 0, models: available("phone", b.models, (m) => m.id) }))
    .filter((b) => b.any || b.models.length);
  const priceOpts = available("price", PRICE_RANGES, (r) => r.id);
  const levelOpts = available("level", LEVELS, (l) => l);
  const bind = (key: Key) => ({
    id: key, name: key, value: sel[key],
    onChange: (e: ChangeEvent<HTMLSelectElement>) => setSel({ ...sel, [key]: e.target.value, ...(key === "state" && { city: "" }) }),
  });

  return (
    <Form action={action} className={vertical ? "grid grid-cols-1 gap-4" : "glass grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[repeat(5,1fr)_auto] lg:items-end"}>
      {fixedService ? <input type="hidden" name="service" value={fixedService} /> : serviceOpts.length > 0 && (
        <div>
          <label className="label" htmlFor="service">Photography service</label>
          <select {...bind("service")} className={`input${gi}`}>
            <option value="">All services</option>
            {serviceOpts.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
          </select>
        </div>
      )}
      {stateOpts.length > 0 && (
        <>
          <div>
            <label className="label" htmlFor="state">State</label>
            <select {...bind("state")} className={`input${gi}`}>
              <option value="">All states</option>
              {stateOpts.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="city">City</label>
            <select {...bind("city")} disabled={!sel.state} className={`input disabled:bg-surface/60 disabled:text-muted${gi}`}>
              <option value="">{sel.state ? "All cities" : "Select state first"}</option>
              {cityOpts.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </div>
        </>
      )}
      {brandOpts.length > 0 && (
        <div>
          <label className="label" htmlFor="phone">Smartphone brand / model</label>
          <select {...bind("phone")} className={`input${gi}`}>
            <option value="">Any smartphone</option>
            {brandOpts.map((b) => (
              <optgroup key={b.slug} label={b.name}>
                {b.any && <option value={`b:${b.slug}`}>Any {b.name}</option>}
                {b.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      )}
      {(priceOpts.length > 0 || budget) && (
        <div>
          <label className="label" htmlFor="price">Price range</label>
          <select {...bind("price")} className={`input${gi}`}>
            <option value="">Any price</option>
            {budget && <option value="lp">{budget.label}</option>}
            {priceOpts.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </div>
      )}
      {vertical && levelOpts.length > 0 && (
        <div>
          <label className="label" htmlFor="level">Package</label>
          <select {...bind("level")} className={`input${gi}`}>
            <option value="">All packages</option>
            {levelOpts.map((l) => <option key={l} value={l}>{l[0].toUpperCase() + l.slice(1)}</option>)}
          </select>
        </div>
      )}
      <button type="submit" className={vertical ? "btn-primary w-full" : "btn-primary sm:col-span-2 lg:col-span-1 lg:h-[42px]"}>{vertical ? "Apply filters" : "Search"}</button>
    </Form>
  );
}

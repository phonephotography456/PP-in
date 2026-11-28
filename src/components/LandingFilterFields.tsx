"use client";
import { useState } from "react";
import type { LandingOptions } from "@/lib/admin-data";

type Selected = { serviceId: string | null; stateId: string | null; cityId: string | null; brandId: string | null; modelId: string | null; minPrice: string | null; maxPrice: string | null };

const label = (o: { name: string; active: boolean }) => (o.active ? o.name : `${o.name} (inactive: matches nothing)`);

/** Landing page filters, picked from the existing master data. City depends on state, model on brand. Empty = any. */
export function LandingFilterFields({ options, value }: { options: LandingOptions; value?: Selected }) {
  const [stateId, setStateId] = useState(value?.stateId ?? "");
  const [brandId, setBrandId] = useState(value?.brandId ?? "");
  const cities = options.cities.filter((c) => c.stateId === stateId);
  const models = options.models.filter((m) => !brandId || m.brandId === brandId);
  const sel = "input disabled:bg-surface disabled:text-muted";

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <label className="label" htmlFor="lp-service">Photography service</label>
        <select id="lp-service" name="serviceId" defaultValue={value?.serviceId ?? ""} className={sel}>
          <option value="">Any service</option>
          {options.services.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="lp-state">State</label>
        <select id="lp-state" name="stateId" value={stateId} onChange={(e) => setStateId(e.target.value)} className={sel}>
          <option value="">Any state</option>
          {options.states.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="lp-city">City</label>
        <select id="lp-city" name="cityId" key={stateId} defaultValue={value?.stateId === stateId ? value?.cityId ?? "" : ""} disabled={!stateId} className={sel}>
          <option value="">{stateId ? "Any city" : "Choose a state first"}</option>
          {cities.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="lp-brand">Smartphone brand</label>
        <select id="lp-brand" name="brandId" value={brandId} onChange={(e) => setBrandId(e.target.value)} className={sel}>
          <option value="">Any brand</option>
          {options.brands.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="lp-model">Smartphone model</label>
        <select id="lp-model" name="modelId" key={brandId} defaultValue={!value?.brandId || value.brandId === brandId ? value?.modelId ?? "" : ""} className={sel}>
          <option value="">Any model</option>
          {models.map((o) => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="lp-min">Min. package price (₹)</label>
          <input id="lp-min" name="minPrice" type="number" min={0} step={1} defaultValue={value?.minPrice ? Number(value.minPrice) : ""} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="lp-max">Max. package price (₹)</label>
          <input id="lp-max" name="maxPrice" type="number" min={0} step={1} defaultValue={value?.maxPrice ? Number(value.maxPrice) : ""} className="input" />
        </div>
      </div>
      <p className="text-xs text-muted md:col-span-2">
        Prices compare with each package&apos;s offer price. Only approved photographers&apos; published packages in active services and locations are shown, and the list updates by itself as packages change.
      </p>
    </div>
  );
}

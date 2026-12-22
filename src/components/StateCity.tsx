"use client";
import { useState } from "react";
import { AreaSelect } from "@/components/AreaSelect";
import { Field } from "@/components/PanelUI";
import { OTHER_CITY } from "@/lib/validate";

type Opt = { id: string; name: string; active: boolean };
type City = Opt & { stateId: string };

/**
 * A photographer's own location: pickers while none is saved yet, read-only once it is (then only an admin can change
 * it; the DB guard enforces the same rule).
 */
export function PhotographerLocation({ states, cities, stateId, cityId, otherCity = null, required = false, areaId = null, areaName = null }: {
  states: Opt[]; cities: City[]; stateId: string | null; cityId: string | null; otherCity?: string | null; required?: boolean; areaId?: string | null; areaName?: string | null;
}) {
  if (!cityId && !otherCity) return <StateCity states={states} cities={cities} stateId={stateId} cityId={cityId} required={required} areaId={areaId} areaName={areaName} />;
  const place = [cityId ? cities.find((c) => c.id === cityId)?.name : otherCity, states.find((s) => s.id === stateId)?.name].filter(Boolean).join(", ");
  return (
    <>
    <div className="sm:col-span-2">
      <p className="label">State / City</p>
      <p className="text-sm">{place}</p>
      <p className="mt-1 text-xs text-muted">To change your location, contact us.</p>
    </div>
    <AreaSelect cityId={cityId} areaId={areaId} areaName={areaName} className="sm:col-span-2" />
    </>
  );
}

/**
 * State + dependent city selects. Inactive options appear only when already selected (history kept). The city list ends
 * with "Other": it shows a text box for a place that is not listed (stored as `otherCity`; an admin can map it later).
 */
export function StateCity({ states, cities, stateId, cityId, otherCity = null, required = false, areaId = null, areaName = null }: {
  states: Opt[]; cities: City[]; stateId: string | null; cityId: string | null; otherCity?: string | null; required?: boolean; areaId?: string | null; areaName?: string | null;
}) {
  const [state, setState] = useState(stateId ?? "");
  const [city, setCity] = useState(cityId ?? (otherCity ? OTHER_CITY : ""));
  const stateOpts = states.filter((s) => s.active || s.id === stateId);
  const cityOpts = cities.filter((c) => c.stateId === state && (c.active || c.id === cityId));
  return (
    <>
      <Field label="State">
        <select name="stateId" required={required} className="input" value={state} onChange={(e) => { setState(e.target.value); setCity(""); }}>
          <option value="">Select state</option>
          {stateOpts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="City">
        <select name="cityId" required={required} className="input" value={city} onChange={(e) => setCity(e.target.value)} disabled={!state}>
          <option value="">Select city</option>
          {cityOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value={OTHER_CITY}>Other</option>
        </select>
      </Field>
      <AreaSelect cityId={city && city !== OTHER_CITY ? city : null} areaId={areaId} areaName={areaName} className="sm:col-span-2" />
      {city === OTHER_CITY && (
        <Field label="Your city or place" className="sm:col-span-2">
          <input name="otherCity" required maxLength={100} className="input" defaultValue={otherCity ?? ""} placeholder="Type your city, town or area" />
        </Field>
      )}
    </>
  );
}

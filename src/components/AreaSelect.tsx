"use client";
import { useEffect, useState } from "react";
import { Field } from "@/components/PanelUI";

type Area = { id: string; name: string; pincode: string | null };
const cache = new Map<string, Area[]>();

/**
 * Optional "Area / locality" select of an enabled city. Its options load from /api/areas when the city is known or
 * changes; the saved area is listed at once (from `areaName`) so the form never shows it empty while loading.
 */
export function AreaSelect({ cityId, areaId = null, areaName = null, className = "" }: { cityId: string | null; areaId?: string | null; areaName?: string | null; className?: string }) {
  const [, setLoadedCity] = useState<string | null>(null); // only re-renders once a city's list has arrived in the cache
  const [value, setValue] = useState(areaId ?? "");

  useEffect(() => {
    if (!cityId || cache.has(cityId)) return;
    let live = true;
    fetch(`/api/areas?city=${cityId}`).then((r) => (r.ok ? r.json() : [])).then((list: Area[]) => {
      cache.set(cityId, list);
      if (live) setLoadedCity(cityId);
    }).catch(() => {});
    return () => { live = false; };
  }, [cityId]);

  if (!cityId) return null;
  const list = cache.get(cityId) ?? null;
  // A choice that is not in this city's list (the city was changed) is dropped.
  const shown = list && !list.some((a) => a.id === value) ? "" : value;
  return (
    <Field label="Area / locality (optional)" className={className} name="areaId">
      <select name="areaId" className="input" value={shown} onChange={(e) => setValue(e.target.value)}>
        <option value="">{list && !list.length ? "No areas listed for this city" : "Select your area"}</option>
        {list ? list.map((a) => <option key={a.id} value={a.id}>{a.name}{a.pincode ? ` – ${a.pincode}` : ""}</option>)
          : areaId && areaName ? <option value={areaId}>{areaName}</option> : null}
      </select>
    </Field>
  );
}

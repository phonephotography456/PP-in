import Link from "next/link";
import { Fragment } from "react";
import { Act, AdminForm, Disclose, PageHeroFields } from "@/components/AdminForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { StatusBadge } from "@/components/StatusBadge";
import { getLocations, isUuid } from "@/lib/admin-data";
import { deleteLocation, saveCity, saveState, setLocationActive, setStateCities } from "../actions";

export const metadata = { title: "Locations" };
// Reads request params: render per request instead of prerendering a shell.
export const instant = false;

type LocationState = Awaited<ReturnType<typeof getLocations>>["states"][number];
const here = (inactive: boolean, state?: string) => `/admin/locations${inactive || state ? "?" : ""}${[inactive && "inactive=1", state && `state=${state}`].filter(Boolean).join("&")}`;

function NameForm({ action, hidden, row, submit }: {
  action: typeof saveState; hidden: Record<string, string>; submit: string;
  row?: { name: string; sortOrder: number; bannerImageUrl: string | null; heading: string | null; description: string | null };
}) {
  return (
    <AdminForm action={action} submit={submit} className="grid gap-3 sm:grid-cols-[1fr_90px_auto] sm:items-end">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Field label="Name"><input name="name" required maxLength={100} defaultValue={row?.name} className="input" /></Field>
      <Field label="Order"><input name="sortOrder" type="number" min={0} max={9999} defaultValue={row?.sortOrder ?? 0} className="input" /></Field>
      <PageHeroFields row={row} className="sm:col-span-3" />
    </AdminForm>
  );
}

/** Active items first, then a divider line, then the inactive ones. Stable: keeps the admin order inside each group. */
function activeFirst<T extends { isActive: boolean }>(items: T[]) {
  return [...items.filter((i) => i.isActive), ...items.filter((i) => !i.isActive)];
}
const DIVIDER = "border-t-2 border-line";
/** True for the first inactive item that follows at least one active item. */
const startsInactive = <T extends { isActive: boolean }>(list: T[], i: number) => !list[i].isActive && i > 0 && list[i - 1].isActive;

function Row({ kind, id, active, uses, children }: { kind: "state" | "city"; id: string; active: boolean; uses: number; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <Disclose label="Edit">{children}</Disclose>
      <Act action={setLocationActive} fields={{ kind, id, active: active ? "0" : "1" }} label={active ? "Deactivate" : "Activate"} />
      {uses === 0 && <Act action={deleteLocation} fields={{ kind, id }} label="Delete" variant="danger" confirm="Delete permanently?" />}
    </div>
  );
}

/** Tick list of a state's cities: ticked = enabled (with all their areas), unticked = disabled. */
function CityTicks({ state }: { state: LocationState }) {
  return (
    <AdminForm action={setStateCities} submit="Save enabled cities" className="grid gap-3">
      <input type="hidden" name="stateId" value={state.id} />
      <ul className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
        {activeFirst(state.cities).map((c, i, list) => (
          <li key={c.id} className={startsInactive(list, i) ? `sm:col-span-2 ${DIVIDER} pt-3` : undefined}>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="cityId" value={c.id} defaultChecked={c.isActive} disabled={c.isActive && c.uses > 0} />
              <span>{c.name}</span>
              <span className="text-xs text-muted">{c.areaCount ? `${c.areaCount} areas` : "no areas"}{c.uses > 0 ? ` · ${c.uses} photographer${c.uses === 1 ? "" : "s"}` : ""}</span>
            </label>
            {c.isActive && c.uses > 0 && <input type="hidden" name="cityId" value={c.id} />}
          </li>
        ))}
      </ul>
    </AdminForm>
  );
}

export default async function Locations({ searchParams }: PageProps<"/admin/locations">) {
  const sp = await searchParams;
  const inactive = sp.inactive === "1";
  const openState = isUuid(sp.state) ? sp.state : undefined;
  const { states, inactiveStates } = await getLocations({ inactive, openState });
  return (
    <>
      <PageTitle title="Locations" sub="Tick the cities you want live. A city's areas (localities) become available to photographers as soon as the city is ticked. Cities used by photographers cannot be unticked here." />
      <Disclose label="Add state" className="mb-6">
        <NameForm action={saveState} hidden={{}} submit="Add state" />
      </Disclose>
      {states.length === 0 && <p className="text-sm text-muted">No states yet.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {activeFirst(states).map((s, i, list) => (
          <Fragment key={s.id}>
          {startsInactive(list, i) && <p className="border-t-2 border-line pt-3 text-sm font-semibold text-muted lg:col-span-2">Inactive states</p>}
          <section id={`state-${s.id}`} className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-bold">{s.name} <StatusBadge status={s.isActive ? "Active" : "Inactive"} /></h2>
              <Row kind="state" id={s.id} active={s.isActive} uses={s.uses + s.cities.length}>
                <NameForm action={saveState} hidden={{ id: s.id }} row={s} submit="Save" />
              </Row>
            </div>
            <p className="mt-2 text-sm text-muted">{s.cityEnabled} of {s.cityTotal} cities enabled</p>
            {s.cities.length > 0 && <Disclose label="Choose enabled cities" className="mt-3"><CityTicks state={s} /></Disclose>}
            {s.hiddenCities > 0 && <Link href={`${here(inactive, s.id)}#state-${s.id}`} className="btn-outline btn-sm mt-3 inline-block">Load {s.hiddenCities} not enabled cities</Link>}
            <details className="mt-3" open={s.cities.length <= 6}>
            <summary className="cursor-pointer text-sm font-semibold">Rename cities and edit areas</summary>
            <ul className="mt-2 divide-y divide-line text-sm">
              {s.cities.length === 0 && <li className="py-2.5 text-muted">{s.hiddenCities ? "No enabled cities." : "No cities."}</li>}
              {activeFirst(s.cities).map((c, i, list) => (
                <li key={c.id} className={`flex flex-wrap items-start justify-between gap-2 py-2.5 ${startsInactive(list, i) ? DIVIDER : ""}`}>
                  <span className="flex flex-wrap items-center gap-2">{c.name}{!c.isActive && <StatusBadge status="Inactive" />}{c.areaCount > 0 && <Link href={`/admin/locations/areas?city=${c.id}`} className="text-xs font-semibold underline">{c.areaCount} areas</Link>}</span>
                  <Row kind="city" id={c.id} active={c.isActive} uses={c.uses}>
                    <NameForm action={saveCity} hidden={{ id: c.id }} row={c} submit="Save" />
                  </Row>
                </li>
              ))}
            </ul>
            </details>
          </section>
          </Fragment>
        ))}
      </div>
      {inactive
        ? <Link href={here(false)} className="btn-outline btn-sm mt-6 inline-block">Hide inactive states</Link>
        : inactiveStates > 0 && <Link href={here(true)} className="btn-outline btn-sm mt-6 inline-block">Load {inactiveStates} inactive states</Link>}
    </>
  );
}

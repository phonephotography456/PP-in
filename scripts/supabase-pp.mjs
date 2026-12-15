// Runs the Supabase CLI against PP.IN only, with its own access token, so another project's `supabase login` on this
// machine (the CLI keeps ONE saved login per Windows user) can never switch the account under a production command.
//   node scripts/supabase-pp.mjs migration list --linked
//   node scripts/supabase-pp.mjs db push --linked --dry-run
// Token: create a personal access token in the Supabase dashboard while signed in as the PP.IN account, then save it as the
// only content of %USERPROFILE%\.pp-in\supabase-token (outside the repo and outside OneDrive), or set SUPABASE_PP_TOKEN.
// The token is never printed. Before every run the script checks that the token sees PP.IN and refuses otherwise.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PP_REF = "fcevkkmtxcdrjrefeuqn";
const file = join(homedir(), ".pp-in", "supabase-token");
const token = (process.env.SUPABASE_PP_TOKEN || (existsSync(file) ? readFileSync(file, "utf8") : "")).trim();
if (!token) {
  console.error(`No PP.IN token. Save a Supabase personal access token (PP.IN account) in ${file} or set SUPABASE_PP_TOKEN.`);
  process.exit(2);
}
const env = { ...process.env, SUPABASE_ACCESS_TOKEN: token };
const run = (args, opts = {}) => spawnSync("npx", ["supabase", ...args], { env, encoding: "utf8", shell: true, ...opts });

const who = run(["projects", "list"]);
let projects = [];
try { projects = JSON.parse(who.stdout.trim().split("\n").pop()).projects ?? []; } catch { /* handled below */ }
if (!projects.some((p) => p.ref === PP_REF && p.name === "PP.IN")) {
  console.error(`Refusing to run: this token does not see PP.IN (${PP_REF}). It sees: ${projects.map((p) => p.name).join(", ") || "nothing"}.`);
  process.exit(3);
}
console.error(`Token OK: PP.IN (${PP_REF}). Running: supabase ${process.argv.slice(2).join(" ")}`);
process.exit(run(process.argv.slice(2), { stdio: "inherit", encoding: undefined }).status ?? 1);

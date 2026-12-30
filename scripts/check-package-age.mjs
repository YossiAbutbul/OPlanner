// Fails when an update brings in an npm package version published less than a
// week ago, indirect packages included.
//   node scripts/check-package-age.mjs <old package-lock.json> <new package-lock.json>
// Used by .github/workflows/dependabot-auto-merge.yml.
import { readFileSync } from "node:fs";

const MIN_DAYS = 7;
const DAY_MS = 86400000;

const versions = (file) =>
  new Map(
    Object.entries(JSON.parse(readFileSync(file, "utf8")).packages)
      .filter(([path, p]) => path && p.version && !p.link)
      // An aliased package has its real name in `name`.
      .map(([path, p]) => {
        const name = p.name ?? path.split("node_modules/").pop();
        return [`${name}@${p.version}`, { name, version: p.version }];
      })
  );

const [oldFile, newFile] = process.argv.slice(2);
const before = versions(oldFile);
const added = [...versions(newFile)].filter(([key]) => !before.has(key)).map(([, p]) => p);

const ageInDays = async ({ name, version }) => {
  const res = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
  if (!res.ok) throw new Error(`npm registry answered ${res.status} for ${name}`);
  const published = Date.parse((await res.json()).time?.[version]);
  if (Number.isNaN(published)) throw new Error(`No publish date for ${name}@${version}`);
  return (Date.now() - published) / DAY_MS;
};

const fresh = [];
for (let i = 0; i < added.length; i += 10) {
  await Promise.all(
    added.slice(i, i + 10).map(async (p) => {
      const days = await ageInDays(p);
      if (days < MIN_DAYS) fresh.push(`${p.name}@${p.version} is ${days.toFixed(1)} days old`);
    })
  );
}

console.log(`${added.length} new package versions, ${fresh.length} younger than ${MIN_DAYS} days`);
if (fresh.length) {
  console.log(fresh.sort().join("\n"));
  process.exit(1);
}

import { mkdirSync, writeFileSync } from "node:fs";
import { consumerExpectationsSchema, providerManifestSchema } from "../src/contracts/schemas.ts";

const directory = new URL("../schemas/", import.meta.url);
mkdirSync(directory, { recursive: true });

for (const schema of [providerManifestSchema, consumerExpectationsSchema]) {
  const filename = schema.$id.slice(schema.$id.lastIndexOf("/") + 1);
  writeFileSync(new URL(filename, directory), `${JSON.stringify(schema, null, 2)}\n`);
}

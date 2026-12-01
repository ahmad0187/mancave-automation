// Ordered list of migrations. Append new migrations; never edit applied ones.
import * as m001 from "./001_initial_schema.mjs";

export const migrations = [{ version: "001", ...m001 }];

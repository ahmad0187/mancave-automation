// Ordered list of migrations. Append new migrations; never edit applied ones.
import * as m001 from "./001_initial_schema.mjs";
import * as m002 from "./002_template_image_header.mjs";

export const migrations = [
  { version: "001", ...m001 },
  { version: "002", ...m002 },
];

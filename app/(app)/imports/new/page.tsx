import { requireUser } from "@/lib/auth/session";
import { countryOptions } from "@/lib/phone";
import { config } from "@/lib/env";
import { PageHeader } from "@/components/ui/misc";
import { ImportWizard } from "@/components/imports/import-wizard";

export const metadata = { title: "Import customers" };

export default async function NewImportPage() {
  await requireUser("imports:run");
  return (
    <>
      <PageHeader title="Import customers" description="Upload a CSV or Excel list, map columns, validate, then import." />
      <ImportWizard countries={countryOptions()} defaultCountry={config.defaultCountry() ?? ""} />
    </>
  );
}

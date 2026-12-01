import { requireUser } from "@/lib/auth/session";
import { countryOptions } from "@/lib/phone";
import { config } from "@/lib/env";
import { PageHeader } from "@/components/ui/misc";
import { CustomerForm } from "@/components/customers/customer-form";
import { emptyCustomer } from "@/components/customers/defaults";

export const metadata = { title: "Add customer" };

export default async function NewCustomerPage() {
  await requireUser("customers:edit");
  return (
    <>
      <PageHeader title="Add customer" description="Create a single customer record." />
      <CustomerForm initial={{ ...emptyCustomer, country: config.defaultCountry() ?? "" }} countries={countryOptions()} />
    </>
  );
}

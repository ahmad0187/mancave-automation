import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getCustomer } from "@/lib/customers";
import { countryOptions } from "@/lib/phone";
import { PageHeader } from "@/components/ui/misc";
import { CustomerForm } from "@/components/customers/customer-form";

export const metadata = { title: "Edit customer" };

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("customers:edit");
  const id = Number((await params).id);
  const data = Number.isInteger(id) && id > 0 ? await getCustomer(id) : null;
  if (!data) notFound();
  const c = data.customer as Record<string, string | number | null>;
  const consent = (ch: string) => data.consents.find((x) => x.channel === ch)?.status ?? "unknown";
  const s = (k: string) => (c[k] == null ? "" : String(c[k]));
  return (
    <>
      <PageHeader title={`Edit ${s("full_name") || `customer #${id}`}`} />
      <CustomerForm
        id={id}
        countries={countryOptions()}
        optedOut={{ whatsapp: Number(c.whatsapp_opted_out) === 1, email: Number(c.email_unsubscribed) === 1 }}
        initial={{
          first_name: s("first_name"),
          last_name: s("last_name"),
          phone: s("phone"),
          whatsapp_number: s("whatsapp_number"),
          whatsapp_same_as_phone: !c.whatsapp_number || c.whatsapp_number === c.phone,
          email: s("email"),
          country: s("country"),
          city: s("city"),
          status: s("status") || "active",
          tags: data.tags.map((t) => t.name),
          whatsapp_consent: consent("whatsapp"),
          email_consent: consent("email"),
          consent_source: "",
          consent_evidence: "",
        }}
      />
    </>
  );
}
